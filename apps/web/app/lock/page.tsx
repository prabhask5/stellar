import type { Metadata } from "next";
import { Take } from "@/components/demo/take";
import { LockRoute } from "./lock-route";

export const metadata: Metadata = { title: "Unlock" };

export default function LockPage() {
  return (
    <Take>
      <LockRoute />
    </Take>
  );
}
