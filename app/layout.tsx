import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {title: '자몽 · 한평생 AI', description: '말 한마디로 시작하는 일. 한평생의 사내 AI 워크스페이스.', manifest:'/manifest.webmanifest', appleWebApp:{capable:true,title:'자몽',statusBarStyle:'default'}, icons:{icon:'/favicon.svg'}};
export default function RootLayout({children}:{children:React.ReactNode}) {return <html lang="ko"><body>{children}</body></html>}
