import { formatWIB } from '@ann/shared';
import QRCode from 'qrcode';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function truncateText(value: string, maxLen: number): string {
  if (value.length <= maxLen) return value;
  return `${value.slice(0, maxLen - 3)}...`;
}

export interface GuestQrCardInput {
  guestName: string;
  tag: string;
  totalPax: number;
  qrCode: string;
  eventName: string;
  eventAt: Date | string;
  restaurantName?: string | null;
}

export async function generateGuestQrSvgCard(input: GuestQrCardInput): Promise<string> {
  const rawQrSvg = await QRCode.toString(input.qrCode, {
    type: 'svg',
    margin: 1,
    width: 220,
    color: { dark: '#141312', light: '#FFFFFF' },
  });

  // Extract inner SVG body so the QR nests cleanly inside our branded card frame.
  const viewBoxMatch = /viewBox="([^"]+)"/.exec(rawQrSvg);
  const viewBox = viewBoxMatch ? viewBoxMatch[1] : '0 0 33 33';
  const innerSvg = rawQrSvg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

  const guestName = escapeXml(truncateText(input.guestName, 34));
  const eventName = escapeXml(truncateText(input.eventName, 40));
  const eventDate = escapeXml(formatWIB(input.eventAt));
  const metaLine = escapeXml(`${input.tag}  |  ${input.totalPax} pax`);
  const venue = input.restaurantName ? escapeXml(truncateText(input.restaurantName, 40)) : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="470" viewBox="0 0 360 470">
  <rect x="0" y="0" width="360" height="470" rx="16" fill="#FDF9F0" />
  <rect x="10" y="10" width="340" height="450" rx="12" fill="#FDFBF8" stroke="#DFD6C9" stroke-width="1.5" />
  <text x="180" y="48" text-anchor="middle" font-family="Montserrat, Arial, sans-serif" font-size="22" font-weight="800" fill="#141312">Ann</text>
  <text x="180" y="65" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="10" font-weight="500" letter-spacing="2.2" fill="#74614C">PAGAR AYU</text>
  <line x1="60" y1="80" x2="300" y2="80" stroke="#DFD6C9" stroke-width="1" />
  <text x="180" y="104" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="13" font-weight="700" fill="#141312">${eventName}</text>
  <text x="180" y="122" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="11" fill="#5C544B">${eventDate}</text>
  ${venue ? `<text x="180" y="138" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="10.5" fill="#767367">${venue}</text>` : ''}
  <rect x="70" y="154" width="220" height="220" rx="8" fill="#FFFFFF" stroke="#DFD6C9" stroke-width="1" />
  <svg x="82" y="166" width="196" height="196" viewBox="${viewBox}">${innerSvg}</svg>
  <text x="180" y="405" text-anchor="middle" font-family="Montserrat, Arial, sans-serif" font-size="15" font-weight="700" fill="#141312">${guestName}</text>
  <text x="180" y="426" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="12" font-weight="600" fill="#74614C">${metaLine}</text>
  <text x="180" y="446" text-anchor="middle" font-family="Plus Jakarta Sans, Arial, sans-serif" font-size="9" fill="#838174">Show this code at reception check-in</text>
</svg>`;
}

export async function generateGuestQrPng(qrCode: string): Promise<Buffer> {
  return QRCode.toBuffer(qrCode, {
    type: 'png',
    width: 400,
    margin: 2,
    color: { dark: '#141312', light: '#FFFFFF' },
  });
}

export async function generateGuestQrDataUrl(qrCode: string): Promise<string> {
  return QRCode.toDataURL(qrCode, {
    width: 240,
    margin: 1,
    color: { dark: '#141312', light: '#FFFFFF' },
  });
}
