/**
 * Ollama options for the agent, from the environment.
 *
 * Ollama otherwise loads a model with the context length it was built for:
 * on a 36 GB Mac, mistral-nemo came up at 262k tokens (50 GB, half on the
 * CPU) and answered 5 to 10 times slower. The agent's prompts need a few
 * thousand tokens. `num_predict` caps a model that keeps writing.
 *
 * @param {object} [extra] - other options, such as temperature
 * @returns {object}
 */
export function modelOptions(extra = {}) {
  return {
    num_ctx: Number(process.env.OLLAMA_NUM_CTX ?? 16384),
    num_predict: Number(process.env.OLLAMA_NUM_PREDICT ?? 4096),
    ...extra,
  };
}

/**
 * Whether a thinking model thinks before answering, from `OLLAMA_THINK`:
 * `0` turns it off, `1` turns it on, unset leaves the model's own default.
 *
 * Some models think by default: `ollama show gemma4:26b` lists thinking with
 * `default true`, and with it the agent's first block took 15 s instead of
 * 1.3 s. Models without thinking never get the field.
 *
 * @returns {{ think?: boolean }}
 */
export function thinkOption() {
  const value = process.env.OLLAMA_THINK;
  if (value === undefined || value === '') return {};
  if (value === '0') return { think: false };
  if (value === '1') return { think: true };
  throw new Error(`OLLAMA_THINK must be 0 or 1, got "${value}"`);
}
