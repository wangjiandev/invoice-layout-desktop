export function reimbursementErrorMessage(error: unknown, fallback: string): string {
  if (
    error instanceof Error &&
    error.message.includes("No handler registered for 'reimbursements:")
  ) {
    return '报销功能已更新，请退出并重新启动应用后再试。';
  }
  return fallback;
}
