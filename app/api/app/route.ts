import { env } from 'cloudflare:workers';
import { handleApp, type Env } from '@/lib/server';
export const dynamic = 'force-dynamic';
export function GET(request: Request) { return handleApp(request, env as unknown as Env); }
export function POST(request: Request) { return handleApp(request, env as unknown as Env); }
