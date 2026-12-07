import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AppConfig } from '../../components/AppIcon';
import { PERMISSIONS } from '../../types/permissions';
import LoadingSpinner from '../../components/LoadingSpinner/LoadingSpinner';
import {
    createPaymentLink,
    lookupOrder,
    type CreateLinkResponse,
    type LookupOrderResponse,
} from '../../services/paymentLink';
import './PaymentLink.css';

export const PaymentLink: AppConfig = {
    name: 'Link de Pagamento',
    path: '/apps/payment-link',
    permissionsNeeded: [PERMISSIONS.PAYMENT_LINK_CREATE],
    permissionsMode: 'any',
};

type LookupState =
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'manual' }   // número vazio/zero → valor digitado
    | { status: 'ready'; data: LookupOrderResponse }
    | { status: 'notFound'; orderNumber: string }
    | { status: 'error'; message: string };

/** Dropdown de parcelamento: as duas primeiras opções mapeiam para valores
 *  especiais (0 e 1), as demais vão de 2 a 24. */
const INSTALLMENT_OPTIONS: { label: string; value: number }[] = [
    { label: 'Parcelamento padrão loja', value: 0 },
    { label: 'Crédito à vista', value: 1 },
    ...Array.from({ length: 23 }, (_, i) => ({
        label: `Até ${i + 2}x`,
        value: i + 2,
    })),
];

function formatReaisInput(cents: number): string {
    if (!Number.isFinite(cents)) return '';
    return (cents / 100).toLocaleString('pt-BR', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
}

function parseReaisInput(raw: string): number {
    // Aceita "1.234,56" ou "1234.56" ou só dígitos (centavos).
    const digits = raw.replace(/\D/g, '');
    if (digits === '') return 0;
    return parseInt(digits, 10);
}

function isBlankOrZero(s: string): boolean {
    const t = s.trim();
    if (t === '') return true;
    return /^0+$/.test(t);
}

export function PaymentLinkPage() {
    const [orderNumber, setOrderNumber] = useState('');
    const [customerName, setCustomerName] = useState('');
    const [amountCents, setAmountCents] = useState(0);
    const [installmentValue, setInstallmentValue] = useState(0); // 0 = padrão loja
    const [customerPhone, setCustomerPhone] = useState('');
    const [lookup, setLookup] = useState<LookupState>({ status: 'idle' });
    const [generating, setGenerating] = useState(false);
    const [generatedLink, setGeneratedLink] = useState<CreateLinkResponse | null>(null);
    const [genError, setGenError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    const debounceRef = useRef<number | null>(null);

    const runLookup = useCallback(async (value: string) => {
        if (isBlankOrZero(value)) {
            setLookup({ status: 'manual' });
            return;
        }
        setLookup({ status: 'loading' });
        try {
            const data = await lookupOrder(value);
            if (!data.found) {
                setLookup({ status: 'notFound', orderNumber: value });
                return;
            }
            setLookup({ status: 'ready', data });
            setCustomerName(data.customerName);
            setAmountCents(Math.round(data.amount * 100));
            setCustomerPhone(data.customerPhone ?? '');
        } catch (err) {
            const message = err instanceof Error ? err.message : 'Erro desconhecido';
            setLookup({ status: 'error', message });
        }
    }, []);

    // Debounce simples da consulta ao Bling quando o número muda.
    useEffect(() => {
        if (debounceRef.current) {
            window.clearTimeout(debounceRef.current);
        }
        debounceRef.current = window.setTimeout(() => {
            runLookup(orderNumber);
        }, 450);
        return () => {
            if (debounceRef.current) window.clearTimeout(debounceRef.current);
        };
    }, [orderNumber, runLookup]);

    const canGenerate = useMemo(() => {
        return customerName.trim().length > 0 && amountCents > 0 && !generating;
    }, [customerName, amountCents, generating]);

    async function handleGenerate() {
        setGenError(null);
        setGeneratedLink(null);
        setCopied(false);
        setGenerating(true);
        try {
            // installments: 0 = "padrão loja" → envia 1 (à vista) como baseline conservador.
            // Se quiser outro comportamento, a regra vive só aqui.
            const installments = installmentValue === 0 ? 1 : installmentValue;
            const resp = await createPaymentLink({
                orderNumber: orderNumber.trim(),
                productName: customerName.trim(),
                amountCents,
                installments,
            });
            setGeneratedLink(resp);
        } catch (err) {
            setGenError(err instanceof Error ? err.message : 'Falha ao gerar o link');
        } finally {
            setGenerating(false);
        }
    }

    async function handleCopy() {
        if (!generatedLink?.shortUrl) return;
        try {
            await navigator.clipboard.writeText(generatedLink.shortUrl);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2200);
        } catch {
            // Fallback: seleciona o input readOnly para o usuário fazer Ctrl+C.
            setGenError('Não foi possível acessar a área de transferência. Copie manualmente o link acima.');
        }
    }

    function handleSendWhatsapp() {
        if (!generatedLink?.shortUrl) return;
        const message = `Olá! Segue o link de pagamento: ${generatedLink.shortUrl}`;
        const phone = (customerPhone || '').replace(/\D/g, '');
        const url = phone
            ? `https://wa.me/${phone}?text=${encodeURIComponent(message)}`
            : `https://web.whatsapp.com/send?text=${encodeURIComponent(message)}`;
        window.open(url, '_blank', 'noopener,noreferrer');
    }

    const lookupHint = (() => {
        switch (lookup.status) {
            case 'loading':
                return <span className="pl-hint">Consultando pedido no Bling…</span>;
            case 'manual':
                return <span className="pl-hint">Número em branco — preencha valor e cliente manualmente.</span>;
            case 'ready':
                return <span className="pl-hint pl-hint-ok">Pedido encontrado no Bling.</span>;
            case 'notFound':
                return (
                    <span className="pl-hint pl-hint-warn">
                        Pedido {lookup.orderNumber} não localizado — digite os dados manualmente.
                    </span>
                );
            case 'error':
                return <span className="pl-hint pl-hint-error">Erro ao consultar Bling: {lookup.message}</span>;
            default:
                return null;
        }
    })();

    return (
        <div className="content pl-wrapper">
            <h1>Link de Pagamento Cielo</h1>

            <div className="pl-form">
                <label className="pl-field">
                    <span className="pl-label">Número do pedido</span>
                    <input
                        type="text"
                        inputMode="numeric"
                        value={orderNumber}
                        onChange={(e) => setOrderNumber(e.target.value)}
                        placeholder="Ex.: 123456 (deixe em branco para valor manual)"
                    />
                    {lookupHint}
                </label>

                <label className="pl-field">
                    <span className="pl-label">Nome do produto ou serviço (cliente)</span>
                    <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Nome fantasia do cliente"
                    />
                </label>

                <label className="pl-field">
                    <span className="pl-label">Valor (R$)</span>
                    <input
                        type="text"
                        inputMode="numeric"
                        value={formatReaisInput(amountCents)}
                        onChange={(e) => setAmountCents(parseReaisInput(e.target.value))}
                        placeholder="0,00"
                    />
                </label>

                <label className="pl-field">
                    <span className="pl-label">Parcelamento</span>
                    <select
                        value={installmentValue}
                        onChange={(e) => setInstallmentValue(Number(e.target.value))}
                    >
                        {INSTALLMENT_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                                {opt.label}
                            </option>
                        ))}
                    </select>
                </label>

                <label className="pl-field">
                    <span className="pl-label">Telefone do cliente (para WhatsApp)</span>
                    <input
                        type="tel"
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="DDI + DDD + número (ex.: 5585999998888)"
                    />
                </label>

                <div className="pl-meta">
                    <span>Expiração: 3 dias</span>
                    <span>Entrega: sem frete</span>
                    <span>Identificação na fatura: PED{(orderNumber || '').trim() || '—'}</span>
                </div>

                <button
                    type="button"
                    className="pl-btn-primary"
                    onClick={handleGenerate}
                    disabled={!canGenerate}
                >
                    {generating ? 'Gerando…' : 'Gerar link'}
                </button>

                {genError && <p className="pl-error">{genError}</p>}
            </div>

            {generating && (
                <div className="pl-loading">
                    <LoadingSpinner />
                    <p>Gerando link na Cielo…</p>
                </div>
            )}

            {generatedLink && (
                <div className="pl-result">
                    <h2>Link gerado</h2>
                    <input
                        readOnly
                        className="pl-link-input"
                        value={generatedLink.shortUrl}
                        onFocus={(e) => e.currentTarget.select()}
                    />
                    <div className="pl-actions">
                        <button type="button" className="pl-btn-secondary" onClick={handleCopy}>
                            {copied ? 'Copiado!' : 'Copiar (Ctrl+V depois)'}
                        </button>
                        <button type="button" className="pl-btn-whatsapp" onClick={handleSendWhatsapp}>
                            Enviar pelo WhatsApp
                        </button>
                    </div>
                    {!customerPhone && (
                        <p className="pl-hint">
                            Sem telefone do cliente — o WhatsApp Web será aberto sem destinatário.
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}

export default PaymentLinkPage;
