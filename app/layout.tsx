import type { Metadata } from 'next';
import './globals.css';
export const metadata: Metadata = {title: 'COSMIC · 한평생 AI', description: '말 한마디로 시작하는 일. 한평생의 사내 AI 워크스페이스.', manifest:'/manifest.webmanifest', appleWebApp:{capable:true,title:'COSMIC',statusBarStyle:'default'}, icons:{icon:[{url:'/favicon.png',type:'image/png',sizes:'64x64'}],apple:'/apple-touch-icon.png'}};
export default function RootLayout({children}:{children:React.ReactNode}) {return <html lang="ko"><body>{children}</body></html>}
