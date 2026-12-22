import type { ToolDefinition } from './types';

/**
 * The tools an agent can reach. A registry is the single place a name is
 * resolved, so a run never executes something the agent was not granted.
 */
export class ToolRegistry {
  private readonly tools = new Map<string, ToolDefinition>();

  register(definition: ToolDefinition): void {
    if (this.tools.has(definition.name)) {
      throw new Error(`Tool already registered: ${definition.name}`);
    }
    this.tools.set(definition.name, definition);
  }

  has(name: string): boolean {
    return this.tools.has(name);
  }

  get(name: string): ToolDefinition | undefined {
    return this.tools.get(name);
  }

  list(): ToolDefinition[] {
    return [...this.tools.values()];
  }

  /** Resolves the granted names, ignoring names the registry does not know. */
  resolve(names: readonly string[]): ToolDefinition[] {
    const resolved: ToolDefinition[] = [];
    for (const name of names) {
      const definition = this.tools.get(name);
      if (definition !== undefined) resolved.push(definition);
    }
    return resolved;
  }
}
