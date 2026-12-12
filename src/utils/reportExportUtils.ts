import { toFaDigits } from './persianAndExport';

export async function copyTableDataToClipboard(
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>
): Promise<boolean> {
  const lines = [
    headers.join('\t'),
    ...rows.map((row) =>
      row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))).join('\t')
    ),
  ];
  const text = lines.join('\n');

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    textarea.style.pointerEvents = 'none';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function triggerCanvasPngDownload(canvas: HTMLCanvasElement, fileBaseName: string): void {
  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${fileBaseName}.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function exportReportToPng(params: {
  chartContainer: HTMLElement | null;
  title: string;
  subtitle: string;
  headers: ReadonlyArray<string>;
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>;
  fileBaseName: string;
}): Promise<void> {
  const { chartContainer, title, subtitle, headers, rows, fileBaseName } = params;

  const svgElement = chartContainer?.querySelector('svg.recharts-surface') as SVGSVGElement | null;
  const padding = 32;
  const headerHeight = 90;
  const scale = 2;

  if (svgElement) {
    const rect = svgElement.getBoundingClientRect();
    const svgW = Math.max(640, Math.round(rect.width || 800));
    const svgH = Math.max(320, Math.round(rect.height || 360));
    const totalW = svgW + padding * 2;
    const totalH = svgH + headerHeight + padding * 2;

    const cloned = svgElement.cloneNode(true) as SVGSVGElement;
    cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    cloned.setAttribute('width', String(svgW));
    cloned.setAttribute('height', String(svgH));

    // Inline computed font family for offline fidelity
    cloned.querySelectorAll('text, tspan').forEach((el) => {
      const existing = el.getAttribute('style') || '';
      if (!existing.includes('font-family')) {
        el.setAttribute('style', `font-family: Vazirmatn, sans-serif; ${existing}`);
      }
    });

    const serializer = new XMLSerializer();
    const svgStr = serializer.serializeToString(cloned);
    const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = (e) => reject(e);
        image.src = url;
      });

      const canvas = document.createElement('canvas');
      canvas.width = totalW * scale;
      canvas.height = totalH * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.scale(scale, scale);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, totalW, totalH);

      // Header
      ctx.direction = 'rtl';
      ctx.textAlign = 'right';
      ctx.fillStyle = '#0f172a';
      ctx.font = 'bold 18px Vazirmatn, sans-serif';
      ctx.fillText(toFaDigits(title), totalW - padding, padding + 22);

      ctx.fillStyle = '#475569';
      ctx.font = '12px Vazirmatn, sans-serif';
      const trimmedSub = subtitle.length > 105 ? `${subtitle.slice(0, 102)}...` : subtitle;
      ctx.fillText(toFaDigits(trimmedSub), totalW - padding, padding + 48);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '11px Vazirmatn, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(new Date().toLocaleDateString('fa-IR'), padding, padding + 22);

      ctx.strokeStyle = '#e2e8f0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padding, padding + headerHeight - 12);
      ctx.lineTo(totalW - padding, padding + headerHeight - 12);
      ctx.stroke();

      ctx.drawImage(img, padding, padding + headerHeight, svgW, svgH);
      triggerCanvasPngDownload(canvas, fileBaseName);
      return;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  // Fallback for table / matrix / heatmap / list reports: render clean canvas table PNG offline
  const maxRows = Math.min(rows.length, 22);
  const colCount = Math.max(1, headers.length);
  const canvasW = Math.max(880, Math.min(1320, colCount * 145 + padding * 2));
  const rowH = 34;
  const tableHeaderH = 38;
  const canvasH = padding * 2 + headerHeight + tableHeaderH + maxRows * rowH + 24;

  const canvas = document.createElement('canvas');
  canvas.width = canvasW * scale;
  canvas.height = canvasH * scale;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.scale(scale, scale);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvasW, canvasH);

  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 18px Vazirmatn, sans-serif';
  ctx.fillText(toFaDigits(title), canvasW - padding, padding + 22);

  ctx.fillStyle = '#475569';
  ctx.font = '12px Vazirmatn, sans-serif';
  const trimmedSub = subtitle.length > 110 ? `${subtitle.slice(0, 107)}...` : subtitle;
  ctx.fillText(toFaDigits(trimmedSub), canvasW - padding, padding + 48);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '11px Vazirmatn, sans-serif';
  ctx.fillText(new Date().toLocaleDateString('fa-IR'), padding, padding + 22);

  const tableW = canvasW - padding * 2;
  const colW = tableW / colCount;
  const startY = padding + headerHeight;

  ctx.fillStyle = '#f1f5f9';
  drawRoundedRect(ctx, padding, startY, tableW, tableHeaderH, 6);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 11px Vazirmatn, sans-serif';
  headers.forEach((h, idx) => {
    const colRight = canvasW - padding - idx * colW;
    const label = h.length > 22 ? `${h.slice(0, 20)}..` : h;
    ctx.fillText(toFaDigits(label), colRight - colW / 2, startY + 23);
  });

  ctx.font = '11px Vazirmatn, sans-serif';
  for (let rIdx = 0; rIdx < maxRows; rIdx++) {
    const y = startY + tableHeaderH + rIdx * rowH;
    if (rIdx % 2 === 1) {
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(padding, y, tableW, rowH);
    }
    ctx.strokeStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.moveTo(padding, y + rowH);
    ctx.lineTo(canvasW - padding, y + rowH);
    ctx.stroke();

    ctx.fillStyle = '#1e293b';
    const row = rows[rIdx] || [];
    for (let cIdx = 0; cIdx < colCount; cIdx++) {
      const val = row[cIdx] === null || row[cIdx] === undefined ? '—' : String(row[cIdx]);
      const clipped = val.length > 24 ? `${val.slice(0, 22)}..` : val;
      const colRight = canvasW - padding - cIdx * colW;
      ctx.fillText(toFaDigits(clipped), colRight - colW / 2, y + 22);
    }
  }

  triggerCanvasPngDownload(canvas, fileBaseName);
}
