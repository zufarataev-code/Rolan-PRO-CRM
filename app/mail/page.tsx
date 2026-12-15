import { redirect } from "next/navigation";

/** Mail lives in the /crm shell. This address only forwards there. */
export default function MailPage() {
  redirect("/crm/mail");
}
