/** Options for extension UI dialogs. */
export interface ExtensionUIDialogOptions {
	/** AbortSignal to programmatically dismiss the dialog. */
	signal?: AbortSignal;
	/** Timeout in milliseconds. Dialog auto-dismisses with live countdown display. */
	timeout?: number;
	/** Mask entered characters in interactive text input. */
	secret?: boolean;
	blocking?: boolean;
	toolCallId?: string;
	/** `supervisor`: the Supervisor reviews the questions; the dialog is hidden from question lists until it escalates. */
	review?: "supervisor";
	/** Resolves when the Supervisor escalates the questions to the user: the open dialog's review becomes `escalated`. */
	escalated?: Promise<void>;
}

/** One ask_questions question as shown to a UI. */
export interface ExtensionUIQuestion {
	question: string;
	header?: string;
	/** Omitted for a free-text question. The UI also offers a free-text "Other" answer. */
	options?: Array<{ label: string; description?: string }>;
	multiSelect?: boolean;
}

export interface ExtensionUIQuestionsResult {
	answers: Record<string, string>;
	cancelled: boolean;
}
