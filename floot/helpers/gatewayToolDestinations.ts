export const gatewayOnlyTools = ['dock-scheduler', 'mapping', 'dock-builder', 'layouts'] as const;

export function isGatewayOnlyTool(key: string) {
  return gatewayOnlyTools.some(tool => tool === key);
}
