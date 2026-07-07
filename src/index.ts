import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { Bot, InlineKeyboard } from "grammy";

const execFileAsync = promisify(execFile);

// ---- Config -----------------------------------------------------------------

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing required env var: ${name}`);
    process.exit(1);
  }
  return v;
}

const BOT_TOKEN = requireEnv("BOT_TOKEN");
const ALLOWED_USER_ID = Number(requireEnv("ALLOWED_USER_ID"));
const OBSIDIAN_VAULT = requireEnv("OBSIDIAN_VAULT");
// Path to the bundled Obsidian CLI client. On the linuxserver image it ships at
// /opt/obsidian/obsidian-cli and connects to the running app via the socket in
// XDG_RUNTIME_DIR (/config/.XDG). Overridable via OBSIDIAN_BIN.
const OBSIDIAN_BIN = process.env.OBSIDIAN_BIN ?? "/opt/obsidian/obsidian-cli";

if (!Number.isFinite(ALLOWED_USER_ID)) {
  console.error("ALLOWED_USER_ID must be numeric");
  process.exit(1);
}

// ---- Categories -------------------------------------------------------------

type Category = "task" | "read" | "shop" | "watch" | "idea";

const CATEGORIES: Record<Category, { label: string; tag: string }> = {
  task: { label: "Task", tag: "#p/task" },
  read: { label: "Read", tag: "#p/read" },
  shop: { label: "Shop", tag: "#p/shop" },
  watch: { label: "Watch", tag: "#p/watch" },
  idea: { label: "Idea", tag: "#p/idea" },
};

function isCategory(v: string): v is Category {
  return v in CATEGORIES;
}

// Pending text keyed by the prompt (keyboard) message id, so several messages
// can be in flight at once and each button resolves to the right text.
const pending = new Map<number, string>();

// ---- Obsidian CLI -----------------------------------------------------------

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function obsidian(args: string[]): Promise<void> {
  // `vault=<name>` must be the first param. No shell — args array avoids any
  // escaping of `#p/...`, spaces or brackets.
  await execFileAsync(OBSIDIAN_BIN, [`vault=${OBSIDIAN_VAULT}`, ...args], {
    timeout: 30_000,
  });
}

// Retry wrapper: at container start the Obsidian app may not be listening yet.
async function obsidianWithRetry(args: string[], attempts = 5): Promise<void> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      await obsidian(args);
      return;
    } catch (err) {
      lastErr = err;
      await sleep(2000);
    }
  }
  throw lastErr;
}

async function appendEntry(text: string, category: Category): Promise<void> {
  const { tag } = CATEGORIES[category];
  // Ensure today's daily note exists (created from the Daily Notes + Templater
  // template if missing), then append under its trailing `## Inbox` heading.
  await obsidianWithRetry(["daily"]);
  await obsidianWithRetry([
    "daily:append",
    `content=- [ ] ${text} ${tag}`,
  ]);
}

// ---- Bot --------------------------------------------------------------------

const bot = new Bot(BOT_TOKEN);

// Whitelist: silently ignore everyone except the one allowed user.
bot.use(async (ctx, next) => {
  if (ctx.from?.id !== ALLOWED_USER_ID) return;
  await next();
});

const keyboard = () =>
  new InlineKeyboard()
    .text(CATEGORIES.task.label, "task")
    .text(CATEGORIES.read.label, "read")
    .text(CATEGORIES.shop.label, "shop")
    .row()
    .text(CATEGORIES.watch.label, "watch")
    .text(CATEGORIES.idea.label, "idea");

bot.on("message:text", async (ctx) => {
  const text = ctx.message.text.trim();
  if (!text) return;
  const prompt = await ctx.reply("Categorize:", { reply_markup: keyboard() });
  pending.set(prompt.message_id, text);
});

bot.on("callback_query:data", async (ctx) => {
  const category = ctx.callbackQuery.data;
  const promptId = ctx.callbackQuery.message?.message_id;

  if (promptId === undefined || !isCategory(category)) {
    await ctx.answerCallbackQuery();
    return;
  }

  const text = pending.get(promptId);
  if (text === undefined) {
    await ctx.answerCallbackQuery({ text: "Expired — send it again." });
    await ctx.editMessageText("⌛ Expired — send it again.").catch(() => {});
    return;
  }

  await ctx.answerCallbackQuery();
  const { label } = CATEGORIES[category];
  try {
    await appendEntry(text, category);
    pending.delete(promptId);
    await ctx.editMessageText(`✅ Added to ${label}`);
  } catch (err) {
    console.error("Obsidian CLI failed:", err);
    await ctx.editMessageText(
      `⚠️ Couldn't add to ${label} (Obsidian not ready?). Send it again to retry.`,
    );
    pending.delete(promptId);
  }
});

bot.catch((err) => {
  console.error("Bot error:", err.error);
});

bot.start({
  onStart: (me) => console.log(`teledian bot started as @${me.username}`),
});
