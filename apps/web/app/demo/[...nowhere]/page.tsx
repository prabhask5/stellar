import { notFound } from "next/navigation";

/** Any other address under `/demo`, so that the page that says so is the demo's as well. */
export default function Nowhere() {
  notFound();
}
