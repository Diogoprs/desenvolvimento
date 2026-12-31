"use client";

import { useSyncExternalStore } from "react";

const semAssinatura = () => () => {};

/**
 * Falso no servidor e na primeira renderização; verdadeiro depois que o React ligou os eventos.
 * Os componentes interativos o expõem em `data-hidratado`, e os testes esperam por ele antes de agir.
 */
export function useHidratado(): boolean {
  return useSyncExternalStore(semAssinatura, () => true, () => false);
}
