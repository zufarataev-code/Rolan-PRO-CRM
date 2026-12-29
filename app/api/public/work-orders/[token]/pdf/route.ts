import { renderWorkOrderPdf, workOrderFileName } from "@/features/work-orders/pdf";
import { getPublicWorkOrder } from "@/features/work-orders/service";

type RouteContext = { params: Promise<{ token: string }> };

export const dynamic = "force-dynamic";

const plain = (status: number, message: string) => new Response(message, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "private, no-store" } });

/** The performer's sheet as a file, made from the project at this very moment. */
export async function GET(_request: Request, context: RouteContext) {
  const found = await getPublicWorkOrder((await context.params).token);
  if (!found) return plain(404, "Ссылка недействительна. Позвоните в RolanPRO.");
  if (!found.sheet) return plain(410, "Заказ-наряд закрыт. Позвоните в RolanPRO.");
  const pdf = await renderWorkOrderPdf(found.sheet);
  const name = workOrderFileName(found.sheet);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      // Inline: Telegram's own browser on an iPhone shows the file with «Поделиться», but ignores an attachment.
      "Content-Disposition": `inline; filename="work-order.pdf"; filename*=UTF-8''${encodeURIComponent(name)}`,
      "Cache-Control": "private, no-store",
    },
  });
}
