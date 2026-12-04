import type { ExtensionAPI } from "../../../src/core/extensions/types.ts";

export default function pauseFirstStreamedText(pi: ExtensionAPI): void {
	pi.on("message_update", async (event, ctx) => {
		const update = event.assistantMessageEvent;
		if (update.type === "text_end" && update.contentIndex === 0) {
			await ctx.ui.confirm("Reply paused", "Release the next reply block?", { timeout: 30_000 });
		}
	});
}
