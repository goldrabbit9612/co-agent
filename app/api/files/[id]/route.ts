import { env } from 'cloudflare:workers';
import { handleFile, type Env } from '@/lib/server';
export const dynamic = 'force-dynamic';
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) { const { id } = await context.params; return handleFile(request, env as unknown as Env, id); }
