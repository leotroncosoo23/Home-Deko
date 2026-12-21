import { NextResponse, type NextRequest } from "next/server";
import { getReceiptUrl } from "../../data";

/**
 * GET /admin/pedidos/[id]/comprobante — abre el comprobante de una
 * transferencia. El depósito es privado: con la sesión del admin se arma un
 * link que dura 2 minutos y se va directo ahí (el link nunca queda en la página).
 */
export async function GET(_request: NextRequest, { params }: RouteContext<"/admin/pedidos/[id]/comprobante">) {
  const { id } = await params;
  const url = await getReceiptUrl(id);
  if (!url) return new NextResponse("No hay un comprobante para este pedido.", { status: 404 });
  const response = NextResponse.redirect(url);
  response.headers.set("Cache-Control", "private, no-store");
  return response;
}
