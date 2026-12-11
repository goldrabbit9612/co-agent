import { env } from 'cloudflare:workers';
import { after } from 'next/server';
import { handleChat, type Env } from '@/lib/server';
export const dynamic = 'force-dynamic';
export function POST(request: Request) { return handleChat(request, env as unknown as Env, task => after(task)); }
