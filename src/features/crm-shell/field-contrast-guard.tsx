"use client";

import { useEffect } from "react";

import { guardFieldContrast } from "./field-contrast";

/** Keeps every text field on the page (and in same-origin frames) readable. Renders nothing. */
export function FieldContrastGuard() {
  useEffect(() => guardFieldContrast(document), []);
  return null;
}
