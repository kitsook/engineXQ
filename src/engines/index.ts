import {
  FAIRY_STOCKFISH_WASM_DESCRIPTOR,
  FairyStockfishWasmAdapter,
} from './adapters/fairyStockfishAdapter';
import {
  PIKAFISH_WASM_DESCRIPTOR,
  PikafishWasmAdapter,
} from './adapters/pikafishAdapter';
import { WUKONG_DESCRIPTOR, WukongEngineAdapter } from './adapters/wukongAdapter';
import { engineRegistry } from './registry';

let defaultsRegistered = false;

export function registerDefaultEngines(): void {
  if (defaultsRegistered) return;
  defaultsRegistered = true;

  engineRegistry.register(WUKONG_DESCRIPTOR, () => new WukongEngineAdapter());
  engineRegistry.register(PIKAFISH_WASM_DESCRIPTOR, () => new PikafishWasmAdapter());
  engineRegistry.register(
    FAIRY_STOCKFISH_WASM_DESCRIPTOR,
    () => new FairyStockfishWasmAdapter(),
  );
}

registerDefaultEngines();

export * from './types';
export * from './protocol';
export * from './difficulty';
export * from './registry';
export * from './weightsCache';
export * from './engineCache';
export * from './adapters/wukongAdapter';
export * from './adapters/pikafishAdapter';
export * from './adapters/fairyStockfishAdapter';
export * from './adapters/wsEngineAdapter';
