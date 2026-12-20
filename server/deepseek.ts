// Both calls use the same server configuration, including the V4 JSON mode.
export function deepseekModel() {
  return process.env.DEEPSEEK_BRIEF_MODEL?.trim() || 'deepseek-chat'
}
export function deepseekOptions(model: string) {
  return {
    model,
    ...(model.startsWith('deepseek-v4')
      ? { thinking: { type: 'disabled' } }
      : {}),
    response_format: { type: 'json_object' },
  }
}
