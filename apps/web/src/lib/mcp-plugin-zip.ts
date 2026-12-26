import { NextResponse } from 'next/server';
import JSZip from 'jszip';
import {
  MIDAD_SKILLS,
  buildCodexFallbackManifest,
  buildMarketplaceManifest,
  buildMcpClientConfig,
  buildPluginIconSvg,
  buildPluginManifest,
  buildPluginReadme,
  getPublicBaseUrl
} from '@qke/mcp';

const PLUGIN_ROOT = 'midad-openai-plugin-bundle';

function resolveRequestBaseUrl(request: Request): string {
  const configured = (process.env.QKE_MCP_PUBLIC_URL || process.env.APP_URL || '').trim();
  if (configured) return configured.replace(/\/+$/, '');

  const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || request.headers.get('host')?.trim();
  const forwardedProto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (host) {
    const protocol = forwardedProto || new URL(request.url).protocol.replace(':', '');
    return `${protocol}://${host}`.replace(/\/+$/, '');
  }

  return getPublicBaseUrl(request.url);
}

export async function createPluginBundleZipBuffer(baseUrl: string): Promise<Uint8Array> {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const zip = new JSZip();

  // Portable Agent Plugins 1.0 layout
  zip.file(`${PLUGIN_ROOT}/plugin.json`, JSON.stringify(buildPluginManifest(cleanBase), null, 2));
  zip.file(`${PLUGIN_ROOT}/mcp.json`, JSON.stringify(buildMcpClientConfig(cleanBase), null, 2));
  zip.file(
    `${PLUGIN_ROOT}/.codex-plugin/plugin.json`,
    JSON.stringify(buildCodexFallbackManifest(cleanBase), null, 2)
  );
  zip.file(
    `${PLUGIN_ROOT}/.agents/plugins/marketplace.json`,
    JSON.stringify(buildMarketplaceManifest(), null, 2)
  );
  zip.file(`${PLUGIN_ROOT}/assets/icon.svg`, buildPluginIconSvg());
  zip.file(`${PLUGIN_ROOT}/README.md`, buildPluginReadme(cleanBase));

  for (const skill of MIDAD_SKILLS) {
    zip.file(`${PLUGIN_ROOT}/skills/${skill.name}/SKILL.md`, skill.markdown);
  }

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function createPluginBundleZipResponse(request: Request): Promise<NextResponse> {
  const baseUrl = resolveRequestBaseUrl(request);
  const zipBytes = await createPluginBundleZipBuffer(baseUrl);
  const body = new Blob([new Uint8Array(zipBytes)], { type: 'application/zip' });

  return new NextResponse(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="${PLUGIN_ROOT}.zip"`,
      'Content-Length': String(zipBytes.byteLength),
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}
