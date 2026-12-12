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
