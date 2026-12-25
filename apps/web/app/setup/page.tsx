import type { Metadata } from "next";
import { Take } from "@/components/demo/take";
import { SetupWizard } from "@/components/setup/wizard";

export const metadata: Metadata = { title: "Setup" };

export default function SetupPage() {
  return (
    <Take>
      <SetupWizard />
    </Take>
  );
}
