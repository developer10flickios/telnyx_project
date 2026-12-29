"use client";

import { createContext, useContext } from "react";

export interface InspectorContextValue {
  inspectNumber: (phoneNumber: string) => void;
  inspectMessage: (messageUuid: string) => void;
}

export const InspectorContext = createContext<InspectorContextValue>({
  inspectNumber: () => {},
  inspectMessage: () => {},
});

export function useInspector() {
  return useContext(InspectorContext);
}
