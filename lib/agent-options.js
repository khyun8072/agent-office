// Model / effort choices for a new session. Paradev's `agents create --model/--effort` rejects anything outside its own
// curated lists (AGENT_MODEL_SUPPORT / AGENT_EFFORT_SUPPORT in the Paradev app), so these follow them, trimmed to what this
// account can run (`agy models` for Antigravity). '' = the agent's own default.
const E5 = ['low', 'medium', 'high', 'xhigh', 'max'];
export const AGENT_OPTIONS = {
  claude: {
    label: 'Claude',
    models: [['', '기본값'], ['fable', 'Fable (최신)'], ['opus', 'Opus (최신)'], ['sonnet', 'Sonnet (최신)'], ['haiku', 'Haiku (최신)'], ['claude-opus-5-5', 'Opus 5.5'], ['claude-sonnet-5-5', 'Sonnet 5.5'], ['claude-fable-5-1', 'Fable 5.1']],
    efforts: E5,
  },
  codex: {
    label: 'Codex',
    models: [['', '기본값'], ['gpt-6.1-sol', 'GPT-6.1 Sol'], ['gpt-6-astra', 'GPT-6 Astra'], ['gpt-6.1-terra', 'GPT-6.1 Terra'], ['gpt-6-sol', 'GPT-6 Sol'], ['gpt-6-luna', 'GPT-6 Luna'], ['gpt-5.6-sol', 'GPT-5.6 Sol'], ['gpt-5.6-terra', 'GPT-5.6 Terra'], ['gpt-5.6-luna', 'GPT-5.6 Luna']],
    efforts: [...E5, 'ultra'],
    effortOnly: { ultra: ['gpt-6.1-sol', 'gpt-6-astra', 'gpt-6.1-terra', 'gpt-6-sol', 'gpt-5.6-sol', 'gpt-5.6-terra'] }, // Luna stops at max
  },
  opencode: {
    label: 'OpenCode',
    // Paradev's list (provider/model). These need that provider signed in inside OpenCode (`opencode auth login`);
    // without one only OpenCode's own free models run, and those are reachable only as '기본값'.
    models: [['', '기본값'], ['anthropic/claude-opus-5-5', 'Claude Opus 5.5'], ['anthropic/claude-sonnet-5-5', 'Claude Sonnet 5.5'], ['anthropic/claude-fable-5-1', 'Claude Fable 5.1'], ['google/gemini-3.8-flash', 'Gemini 3.8 Flash'], ['openai/gpt-6-astra', 'GPT-6 Astra'], ['openai/gpt-6-sol', 'GPT-6 Sol'], ['openai/gpt-6-luna', 'GPT-6 Luna'], ['openai/gpt-5.6-sol', 'GPT-5.6 Sol'], ['openai/gpt-5.6-terra', 'GPT-5.6 Terra'], ['openai/gpt-5.6-luna', 'GPT-5.6 Luna']],
    efforts: [], // Paradev has no effort override for OpenCode
  },
  agy: {
    label: 'Antigravity',
    // Gemini 4 Neon (agy's default) is not in Paradev's list, so it is only reachable as '기본값'
    models: [['', '기본값 (Gemini 4 Neon · High)'], ['gemini-4-argon', 'Gemini 4 Argon'], ['gemini-3.8-flash', 'Gemini 3.8 Flash']],
    efforts: ['low', 'medium', 'high'],
    effortNeedsModel: true, // Paradev: agy effort only together with a model
  },
};
export function effortsFor(agent, model) {
  const o = AGENT_OPTIONS[agent]; if (!o) return [];
  if (o.effortNeedsModel && !model) return [];
  return o.efforts.filter((e) => !o.effortOnly?.[e] || (model && o.effortOnly[e].includes(model)));
}
