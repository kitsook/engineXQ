import type { EngineDescriptor, XiangqiEngine } from './types';

export type EngineFactory = () => XiangqiEngine;

interface RegistryEntry {
  descriptor: EngineDescriptor;
  factory: EngineFactory;
}

export class EngineRegistry {
  private entries = new Map<string, RegistryEntry>();
  private listeners = new Set<() => void>();

  register(descriptor: EngineDescriptor, factory: EngineFactory): void {
    this.entries.set(descriptor.id, { descriptor, factory });
    this.notify();
  }

  unregister(id: string): void {
    if (this.entries.delete(id)) {
      this.notify();
    }
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  getDescriptor(id: string): EngineDescriptor | undefined {
    return this.entries.get(id)?.descriptor;
  }

  listDescriptors(): EngineDescriptor[] {
    return Array.from(this.entries.values()).map((e) => e.descriptor);
  }

  create(id: string): XiangqiEngine {
    const entry = this.entries.get(id);
    if (!entry) {
      throw new Error(`Xiangqi engine "${id}" is not registered`);
    }
    return entry.factory();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const fn of this.listeners) {
      fn();
    }
  }
}

export const engineRegistry = new EngineRegistry();
