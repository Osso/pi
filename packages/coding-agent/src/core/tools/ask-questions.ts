import { Text } from "@earendil-works/pi-tui";
import { type Static, Type } from "typebox";
import type { Theme } from "../../modes/interactive/theme/theme.ts";
import {
	type DesktopNotificationHandle,
	PERSISTENT_DESKTOP_NOTIFICATION_EXPIRE_TIME_MS,
	sendDesktopNotification,
} from "../desktop-notification.ts";
import type {
	ExtensionContext,
	ExtensionUIContext,
	ExtensionUIDialogOptions,
	ToolDefinition,
} from "../extensions/types.ts";
import {
	enqueueStoredRuntimeMailboxMessage,
	type RuntimeMailboxAddress,
	type RuntimeMailboxMessage,
} from "../session-control-db.ts";
import { type AskQuestionsPanelResult, createAskQuestionsPanel } from "./ask-questions-panel.ts";
import { askSupervisorQuestions, type SupervisorQuestionReply } from "./ask-questions-supervisor.ts";

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 4;
const MAX_QUESTIONS = 4;
const ASK_QUESTIONS_NOTIFICATION_TITLE = "Pi question needs input";
const QUEUED_ANSWER_MESSAGE_ID_PREFIX = "ask_questions:";
const QUEUED_ANSWER_TITLE_PREFIX = "User answered questions (request ";
const SUPERVISOR_ANSWER_TITLE_PREFIX = "Supervisor answered questions (request ";

const questionOptionSchema = Type.Object({
	label: Type.String({
		description: "Concise display text for this option. Should be unique within the question.",
	}),
	description: Type.Optional(
		Type.String({ description: "Optional explanation of this option's meaning or trade-offs." }),
	),
	preview: Type.Optional(
		Type.String({
			description:
				"Optional preview content for compatibility with AskUserQuestion-style callers. Pi currently returns it in details but does not render a dedicated preview pane.",
		}),
	),
});

const questionSchema = Type.Object({
	question: Type.String({
		description: "The complete question to ask the user. Should be clear, specific, and end with a question mark.",
	}),
	header: Type.Optional(
		Type.String({
			description: "Very short label displayed in summaries. Examples: 'Auth', 'Library', 'Approach'.",
		}),
	),
	options: Type.Optional(
		Type.Array(questionOptionSchema, {
			minItems: MIN_OPTIONS,
			maxItems: MAX_OPTIONS,
			description:
				"Provide 2-4 distinct choices; Pi adds Other automatically. Omit options for a free-text question.",
		}),
	),
	multiSelect: Type.Optional(
		Type.Boolean({ description: "Set true to allow multiple answers instead of one mutually exclusive answer." }),
	),
});

const askQuestionsSchema = Type.Object({
	blocking: Type.Boolean({
		description:
			"Required. True waits for answers; false queues questions and returns immediately, with answers delivered later to your inbox. Continue only work independent of unanswered questions.",
	}),
	questions: Type.Array(questionSchema, {
		minItems: 1,
		maxItems: MAX_QUESTIONS,
		description: "Questions to ask the user (1-4 questions).",
	}),
	metadata: Type.Optional(
		Type.Record(Type.String(), Type.Unknown(), {
			description: "Optional metadata for callers. Not displayed to the user.",
		}),
	),
});

export type AskQuestionsToolInput = Static<typeof askQuestionsSchema>;

export interface AskQuestionsToolDetails {
	blocking: boolean;
	queued?: boolean;
	requestId?: string;
	questions: AskQuestionsToolInput["questions"];
	answers: Record<string, string>;
	cancelled: boolean;
	/** Set when a Supervisor reply answered: the Supervisor itself, or the user in the Supervisor session. */
	answeredBy?: "supervisor" | "user";
	metadata?: Record<string, unknown>;
}

export function validateQuestions(questions: AskQuestionsToolInput["questions"]): void {
	if (questions.length < 1 || questions.length > MAX_QUESTIONS) {
		throw new Error(`ask_questions requires 1-${MAX_QUESTIONS} questions`);
	}
	const questionTexts = new Set<string>();
	for (const question of questions) {
		if (questionTexts.has(question.question)) {
			throw new Error(`Duplicate question text: ${question.question}`);
		}
		questionTexts.add(question.question);
		validateQuestionOptions(question);
	}
}

function validateQuestionOptions(question: AskQuestionsToolInput["questions"][number]): void {
	if (question.options === undefined) {
		if (question.multiSelect) throw new Error(`Free-text question "${question.question}" cannot use multiSelect`);
		return;
	}
	if (question.options.length < MIN_OPTIONS || question.options.length > MAX_OPTIONS) {
		throw new Error(`Question "${question.question}" requires ${MIN_OPTIONS}-${MAX_OPTIONS} options`);
	}
	const optionLabels = new Set<string>();
	for (const option of question.options) {
		if (optionLabels.has(option.label)) {
			throw new Error(`Duplicate option label "${option.label}" in question "${question.question}"`);
		}
		optionLabels.add(option.label);
	}
}

const questionQueues = new WeakMap<ExtensionUIContext, Promise<void>>();

type AnsweredBy = NonNullable<AskQuestionsToolDetails["answeredBy"]>;

export type AskQuestionsAnswer = AskQuestionsPanelResult & { answeredBy?: AnsweredBy };

/** The first answer for one request wins: the local panel, or a Supervisor reply that closes it. */
interface QuestionPanelRace {
	result?: AskQuestionsAnswer;
	close?: (result: AskQuestionsAnswer) => void;
	/** Resolves a request still waiting behind another panel. */
	settleQueued?: (result: AskQuestionsAnswer) => void;
}

function settleQuestionRace(race: QuestionPanelRace, result: AskQuestionsAnswer): void {
	if (race.result) return;
	race.result = result;
	race.close?.(result);
	race.settleQueued?.(result);
}

/** An aborted turn closes its open or queued panel as cancelled. */
function cancelQuestionRaceOnAbort(race: QuestionPanelRace, signal: AbortSignal | undefined): void {
	const close = () => settleQuestionRace(race, { answers: {}, cancelled: true });
	if (signal?.aborted) close();
	else signal?.addEventListener("abort", close, { once: true });
}

type QuestionUiContext = Pick<ExtensionContext, "ui" | "sessionManager" | "mode">;
type QuestionDialogMetadata = Pick<ExtensionUIDialogOptions, "blocking" | "toolCallId" | "review" | "escalated">;

async function showQuestions(
	ctx: QuestionUiContext,
	questions: AskQuestionsToolInput["questions"],
	race: QuestionPanelRace,
	metadata?: QuestionDialogMetadata,
): Promise<AskQuestionsAnswer> {
	if (race.result) return race.result;
	const notification = notifyAskQuestionsWaiting(questions.length, ctx.sessionManager);
	try {
		if (ctx.mode !== "tui" && ctx.ui.questions) {
			// A Supervisor answer or cancellation dismisses the client's questions.
			const dismissal = new AbortController();
			race.close = () => dismissal.abort();
			const result = await ctx.ui.questions(questions, { signal: dismissal.signal, ...metadata });
			race.result ??= result;
			return race.result;
		}
		await ctx.ui.custom<AskQuestionsAnswer>((tui, theme, keybindings, done) => {
			const finish = (result: AskQuestionsAnswer) => {
				race.result ??= result;
				done(result);
			};
			race.close = finish;
			return createAskQuestionsPanel({
				questions,
				theme,
				keybindings,
				requestRender: () => tui.requestRender(),
				done: finish,
			});
		});
		if (!race.result) throw new Error("ask_questions panel closed without a result");
		return race.result;
	} finally {
		closeAskQuestionsNotification(notification);
	}
}

function queueQuestions(
	ctx: QuestionUiContext,
	questions: AskQuestionsToolInput["questions"],
	race: QuestionPanelRace = {},
	metadata?: QuestionDialogMetadata,
): Promise<AskQuestionsAnswer> {
	const ui = ctx.ui;
	const previous = questionQueues.get(ui) ?? Promise.resolve();
	const result = previous.then(() => showQuestions(ctx, questions, race, metadata));
	// A cancellation or Supervisor answer settles the request without waiting for earlier panels.
	const settledEarly = new Promise<AskQuestionsAnswer>((resolve) => {
		race.settleQueued = resolve;
	});
	// Each caller handles its own failure; a failed panel must not strand later requests.
	const settled = result.then(
		() => undefined,
		() => undefined,
	);
	questionQueues.set(ui, settled);
	void settled.then(() => {
		if (questionQueues.get(ui) === settled) questionQueues.delete(ui);
	});
	return race.result ? Promise.resolve(race.result) : Promise.race([result, settledEarly]);
}

/** Opens the questions panel in this UI's question queue; used for questions the Supervisor escalated. */
export function askQuestionsInUi(
	ctx: QuestionUiContext,
	questions: AskQuestionsToolInput["questions"],
	signal?: AbortSignal,
): Promise<AskQuestionsPanelResult> {
	const race: QuestionPanelRace = {};
	cancelQuestionRaceOnAbort(race, signal);
	return queueQuestions(ctx, questions, race);
}

function supervisorAnswerResult(reply: Extract<SupervisorQuestionReply, { kind: "answer" }>): AskQuestionsAnswer {
	const answers = Object.fromEntries(
		Object.entries(reply.answers).map(([question, answer]) => {
			const reason = reply.reasons[question];
			return [question, reply.answeredBy === "supervisor" && reason ? `${answer} (Supervisor: ${reason})` : answer];
		}),
	);
	return { answers, cancelled: false, answeredBy: reply.answeredBy };
}

/**
 * Opens the local panel and, when a Supervisor session is configured, posts the questions to it too.
 * A Supervisor answer closes the panel; a local answer or cancellation withdraws the posted question.
 */
async function askQuestions(
	ctx: ExtensionContext,
	requestId: string,
	params: AskQuestionsToolInput,
	signal: AbortSignal | undefined,
): Promise<AskQuestionsAnswer> {
	const race: QuestionPanelRace = {};
	cancelQuestionRaceOnAbort(race, signal);
	let escalate = () => {};
	const escalated = new Promise<void>((resolve) => {
		escalate = resolve;
	});
	const supervisor = askSupervisorQuestions(ctx, requestId, params, (reply) => {
		if (reply.kind === "escalate") {
			ctx.ui.notify(`The Supervisor asked the user to answer: ${reply.reason}`, "info");
			escalate();
			return;
		}
		settleQuestionRace(race, supervisorAnswerResult(reply));
	});
	try {
		const result = await queueQuestions(ctx, params.questions, race, {
			blocking: params.blocking,
			toolCallId: requestId,
			...(supervisor ? { review: "supervisor" as const, escalated } : {}),
		});
		if (result.answeredBy) supervisor?.stop();
		else supervisor?.withdraw(result.cancelled ? undefined : result.answers);
		return result;
	} catch (error) {
		supervisor?.withdraw();
		throw error;
	}
}

interface QuestionInboxTarget {
	controlDbPath: string;
	sessionPath: string;
	recipient: RuntimeMailboxAddress;
}

function captureQuestionInboxTarget(ctx: ExtensionContext): QuestionInboxTarget {
	const controlDbPath = ctx.controlDbPath;
	const sessionPath = ctx.sessionManager.getSessionFile();
	if (!controlDbPath || !sessionPath)
		throw new Error("Nonblocking ask_questions requires a persisted session and control database");
	return {
		controlDbPath,
		sessionPath,
		recipient: { sessionId: ctx.sessionManager.getSessionId(), agentId: ctx.multiAgentAgentId ?? null },
	};
}

function enqueueQuestionAnswer(target: QuestionInboxTarget, requestId: string, body: string): void {
	const messageId = `${QUEUED_ANSWER_MESSAGE_ID_PREFIX}${requestId}`;
	const sender = { sessionId: target.recipient.sessionId, agentId: null };
	enqueueStoredRuntimeMailboxMessage(target.controlDbPath, {
		kind: "reply",
		message: {
			body,
			id: messageId,
			kind: "reply",
			status: "pending",
			fromAgentId: "main",
			toAgentId: target.recipient.agentId ?? "main",
		},
		recipient: target.recipient,
		sender,
		storeRef: { messageId, sessionPath: target.sessionPath },
	});
}

async function deliverQueuedAnswers(
	ui: ExtensionUIContext,
	target: QuestionInboxTarget,
	requestId: string,
	pending: Promise<AskQuestionsAnswer>,
): Promise<void> {
	let body: string;
	try {
		const { answers, cancelled, answeredBy } = await pending;
		const titlePrefix = answeredBy === "supervisor" ? SUPERVISOR_ANSWER_TITLE_PREFIX : QUEUED_ANSWER_TITLE_PREFIX;
		const title = cancelled ? `Questions cancelled (request ${requestId})` : `${titlePrefix}${requestId}):`;
		body = `${title}\n${formatAnswers(answers)}`;
	} catch (error) {
		body = `Questions failed (request ${requestId}): ${error instanceof Error ? error.message : String(error)}`;
		ui.notify(body, "error");
	}
	try {
		enqueueQuestionAnswer(target, requestId, body);
	} catch (error) {
		const message = `Failed to deliver question answer (request ${requestId}): ${error instanceof Error ? error.message : String(error)}`;
		console.error(message);
		ui.notify(message, "error");
	}
}

/**
 * The request ID when `message` is this session's own reply to a nonblocking ask_questions call
 * (answered, cancelled, or failed); undefined for every other mailbox message.
 */
export function readQueuedQuestionRequestId(message: RuntimeMailboxMessage, sessionId: string): string | undefined {
	const isOwnReply =
		message.kind === "reply" &&
		message.senderHost === undefined &&
		message.sender.sessionId === sessionId &&
		message.recipient.sessionId === sessionId;
	if (!isOwnReply || !message.storeRef.messageId.startsWith(QUEUED_ANSWER_MESSAGE_ID_PREFIX)) return undefined;
	return message.storeRef.messageId.slice(QUEUED_ANSWER_MESSAGE_ID_PREFIX.length);
}

/**
 * The user's answers when `message` is this session's own reply to a nonblocking ask_questions call;
 * undefined for cancelled or failed questions and for every other mailbox message.
 */
export function readQueuedQuestionAnswers(message: RuntimeMailboxMessage, sessionId: string): string | undefined {
	if (readQueuedQuestionRequestId(message, sessionId) === undefined) return undefined;
	return message.body.startsWith(QUEUED_ANSWER_TITLE_PREFIX) ? message.body : undefined;
}

function formatAnswers(answers: Record<string, string>): string {
	return Object.entries(answers)
		.map(([question, answer]) => `- ${question} → ${answer || "(no selection)"}`)
		.join("\n");
}

interface AskQuestionsRenderState {
	callText?: Text;
	details?: AskQuestionsToolDetails;
}

function formatQuestionAnswer(question: string, details: AskQuestionsToolDetails | undefined, theme: Theme): string {
	const line = `  ${theme.fg("toolOutput", question)}`;
	if (!details) return line;
	if (details.queued) return `${line} ${theme.fg("warning", "→ (queued)")}`;
	const answer = details.answers[question];
	if (answer === undefined) return `${line} ${theme.fg("warning", "→ (cancelled)")}`;
	return `${line} ${theme.fg("accent", `→ ${answer || "(no selection)"}`)}`;
}

// The call row carries the answers so they stay visible when tool output is hidden.
function formatAskQuestionsCall(
	args: AskQuestionsToolInput | undefined,
	details: AskQuestionsToolDetails | undefined,
	theme: Theme,
): string {
	const questions = args?.questions ?? [];
	const label = questions.length === 1 ? "1 question" : `${questions.length} questions`;
	const title = `${theme.fg("toolTitle", theme.bold("ask_questions"))} ${theme.fg("accent", label)}`;
	return [title, ...questions.map((question) => formatQuestionAnswer(question.question, details, theme))].join("\n");
}

function unavailableResult(params: AskQuestionsToolInput) {
	return {
		content: [
			{
				type: "text" as const,
				text: "Error: ask_questions requires an interactive TUI session or an RPC client that answers questions",
			},
		],
		details: {
			blocking: params.blocking,
			questions: params.questions,
			answers: {},
			cancelled: true,
			metadata: params.metadata,
		},
		isError: true,
	};
}

function cancelledResult(params: AskQuestionsToolInput, answers: Record<string, string>) {
	const answered = Object.keys(answers).length > 0;
	const text = answered
		? `Questions cancelled; answers given so far:\n${formatAnswers(answers)}`
		: "Questions cancelled";
	return {
		content: [{ type: "text" as const, text }],
		details: {
			blocking: params.blocking,
			questions: params.questions,
			answers,
			cancelled: true,
			metadata: params.metadata,
		},
	};
}

function answeredResult(params: AskQuestionsToolInput, answers: Record<string, string>, answeredBy?: AnsweredBy) {
	const answerer = answeredBy === "supervisor" ? "Supervisor" : "User";
	return {
		content: [{ type: "text" as const, text: `${answerer} answered questions:\n${formatAnswers(answers)}` }],
		details: {
			blocking: params.blocking,
			questions: params.questions,
			answers,
			cancelled: false,
			...(answeredBy ? { answeredBy } : {}),
			metadata: params.metadata,
		},
	};
}

function formatAskQuestionsNotificationBody(questionCount: number): string {
	return questionCount === 1 ? "Pi is waiting for your answer." : "Pi is waiting for your answers.";
}

function notifyAskQuestionsWaiting(
	questionCount: number,
	sessionManager: ExtensionContext["sessionManager"],
): DesktopNotificationHandle | undefined {
	try {
		return sendDesktopNotification(
			{
				body: formatAskQuestionsNotificationBody(questionCount),
				expireTimeMs: PERSISTENT_DESKTOP_NOTIFICATION_EXPIRE_TIME_MS,
				title: ASK_QUESTIONS_NOTIFICATION_TITLE,
				urgency: "normal",
			},
			{ sessionName: sessionManager.getSessionName(), sessionManager },
		);
	} catch (error) {
		console.error("Failed to send ask_questions desktop notification:", error);
		return undefined;
	}
}

function closeAskQuestionsNotification(notification: DesktopNotificationHandle | undefined): void {
	try {
		notification?.close();
	} catch (error) {
		console.error("Failed to close ask_questions desktop notification:", error);
	}
}

function startQueuedQuestionRequest(toolCallId: string, params: AskQuestionsToolInput, ctx: ExtensionContext) {
	const ui = ctx.ui;
	const target = captureQuestionInboxTarget(ctx);
	// Queued questions outlive the turn that asked them, so the turn's abort must not cancel them.
	const pending = askQuestions(ctx, toolCallId, params, undefined);
	void deliverQueuedAnswers(ui, target, toolCallId, pending).catch((error: unknown) => {
		console.error(`Failed question delivery handler (request ${toolCallId}):`, error);
	});
	return {
		content: [
			{
				type: "text" as const,
				text: `Questions queued (request ${toolCallId}). Continue independent work; answers will arrive in your inbox.`,
			},
		],
		details: {
			blocking: false,
			queued: true,
			requestId: toolCallId,
			questions: params.questions,
			answers: {},
			cancelled: false,
			metadata: params.metadata,
		},
	};
}

export function createAskQuestionsToolDefinition(): ToolDefinition<typeof askQuestionsSchema, AskQuestionsToolDetails> {
	return {
		name: "ask_questions",
		label: "ask_questions",
		description:
			"Ask the user questions with choices or free-text answers. Explicitly choose blocking to wait, or nonblocking to queue questions and receive answers through your inbox while work continues.",
		promptSnippet: "Ask all user questions through this tool; explicitly choose blocking or nonblocking",
		promptGuidelines: [
			"Use ask_questions only in interactive sessions when you need user preferences, requirement clarification, or a decision between approaches.",
			"Always use ask_questions for questions to the user; never ask for user input in chat. Omit options for free-text questions.",
			"Always specify blocking explicitly. Use true when progress depends on the answer; use false to queue questions and continue independent authorized work. Nonblocking answers and cancellation arrive as inbox messages correlated by requestId.",
			"For multiple-choice questions, provide 2-4 distinct options. Do not include an Other option; Pi adds it automatically.",
			"If you recommend an option, make it first and add '(Recommended)' to its label.",
		],
		parameters: askQuestionsSchema,
		approvalRequired: false,
		executionMode: "sequential",
		async execute(toolCallId, params, signal, _onUpdate, ctx) {
			if (typeof params.blocking !== "boolean")
				throw new Error("ask_questions requires explicit blocking: true or false");
			if (!ctx.hasUI || (ctx.mode !== "tui" && !ctx.ui.questions)) return unavailableResult(params);
			validateQuestions(params.questions);
			if (!params.blocking) return startQueuedQuestionRequest(toolCallId, params, ctx);
			const { answers, cancelled, answeredBy } = await askQuestions(ctx, toolCallId, params, signal);
			return cancelled ? cancelledResult(params, answers) : answeredResult(params, answers, answeredBy);
		},
		renderCall(args, theme, context) {
			const state = context.state as AskQuestionsRenderState;
			const text = (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
			state.callText = text;
			text.setText(formatAskQuestionsCall(args, state.details, theme));
			return text;
		},
		renderResult(result, _options, theme, context) {
			const state = context.state as AskQuestionsRenderState;
			state.details = result.details;
			state.callText?.setText(formatAskQuestionsCall(context.args, state.details, theme));
			return (context.lastComponent as Text | undefined) ?? new Text("", 0, 0);
		},
	};
}
