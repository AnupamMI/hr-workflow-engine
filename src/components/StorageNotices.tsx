"use client";
import { useEffect } from "react";
import { takeStorageNotice, useAppState } from "@/lib/store/store";
import { toast } from "./Toaster";

/** Tells the user, once, if saved data had to be reset or upgraded, or can't be saved. */
export function StorageNotices() {
  const state = useAppState();
  useEffect(() => {
    const n = takeStorageNotice();
    if (n) toast({ tone: n.tone, title: n.title, body: n.body }, 10_000);
  }, [state]);
  return null;
}
