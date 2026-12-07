import { fetchWithInterceptors } from '../api/client';

export interface LookupOrderResponse {
    found: boolean;
    orderNumber: string;
    customerName: string;
    customerPhone?: string;
    /** Em reais (float), como vem do Bling. */
    amount: number;
}

export interface CreateLinkRequest {
    orderNumber: string;
    productName: string;
    /** Centavos — inteiro. */
    amountCents: number;
    /** 1..24. */
    installments: number;
}

export interface CreateLinkResponse {
    id?: string;
    shortUrl: string;
}

export async function lookupOrder(orderNumber: string): Promise<LookupOrderResponse> {
    const res = await fetchWithInterceptors(`/payment-link/orders/${encodeURIComponent(orderNumber)}`);
    if (!res.ok) {
        const body = await res.text();
        throw new Error(`Falha ao consultar pedido no Bling (${res.status}): ${body}`);
    }
    return (await res.json()) as LookupOrderResponse;
}

export async function createPaymentLink(req: CreateLinkRequest): Promise<CreateLinkResponse> {
    const res = await fetchWithInterceptors('/payment-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(req),
    });
    if (!res.ok) {
        const body = await res.text();
        throw new Error(`Falha ao gerar link Cielo (${res.status}): ${body}`);
    }
    return (await res.json()) as CreateLinkResponse;
}
