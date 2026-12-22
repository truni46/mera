import { logger } from '@mera/config';
import {
  deleteConnectorTools,
  findConnectorByIdOnly,
  listConnectorTools,
  updateConnectorById,
  upsertConnectorTools,
  type ConnectorToolRow,
  type Database,
} from '@mera/db';
import { defaultPermissionForCategory, type ToolCategory } from '@mera/tools';
import { ApiError } from '../../common/errors';
import { listRawDescriptors } from './sources';

const TOOL_CATEGORY_VALUES: readonly ToolCategory[] = ['read', 'write', 'delete', 'other'];

export interface SyncConnectorOptions {
  fetch?: typeof fetch;
}

/**
 * Refreshes `connectorTools` from the adapter/MCP manifest without touching
 * user-adjusted permissions. Tools removed from the source are deleted.
 */
export async function syncConnectorToolRows(
  db: Database,
  connectorId: string,
  options: SyncConnectorOptions = {},
): Promise<ConnectorToolRow[]> {
  const connector = await findConnectorByIdOnly(db, connectorId);
  if (connector === null) throw new ApiError(404, 'Connector not found');
  const descriptors = await listRawDescriptors(db, connector, options);
  const tools = descriptors.map((descriptor) => {
    const rawCategory = descriptor.metadata?.category;
    const category = TOOL_CATEGORY_VALUES.includes(rawCategory as ToolCategory)
      ? (rawCategory as ToolCategory)
      : 'other';
    return {
      toolName: descriptor.originalName,
      displayName: descriptor.displayName ?? null,
      description: descriptor.description,
      inputSchema: descriptor.parameters,
      outputSchema: undefined,
      category,
      permission:
        descriptor.permission ?? defaultPermissionForCategory(category),
      metadata: descriptor.metadata ?? {},
      syncedAt: new Date(),
    };
  });
  await upsertConnectorTools(db, connectorId, tools);
  await deleteConnectorTools(
    db,
    connectorId,
    tools.map((tool) => tool.toolName),
  );
  const updated = await updateConnectorById(db, connectorId, connector.userId, {
    lastSyncedAt: new Date(),
    lastError: null,
  });
  const rows = await listConnectorTools(db, connectorId);
  logger.info(
    { connectorId, toolCount: rows.length, status: updated?.status },
    'connector tools synced',
  );
  return rows;
}
