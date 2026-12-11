// 자몽 캐릭터. 기본은 얼굴(아바타용), variant="full"은 전신(첫 화면용).
const FACE = '/mascot/jamong-face.webp';
const FACE_2X = '/mascot/jamong-face@2x.webp';
const BODY = '/mascot/jamong-body.webp';
const BODY_RATIO = 1027 / 1263; // 전신 이미지 가로/세로

export default function Mascot({size = 60, thinking = false, variant = 'face'}: {size?: number; thinking?: boolean; variant?: 'face' | 'full'}) {
  const className = 'mascot mascot-' + variant + (thinking ? ' thinking' : '');
  if (variant === 'full') {
    return <img src={BODY} width={Math.round(size * BODY_RATIO)} height={size} alt="자몽 캐릭터" className={className} draggable={false}/>;
  }
  return <img src={size > 128 ? FACE_2X : FACE} srcSet={`${FACE} 1x, ${FACE_2X} 2x`} width={size} height={size} alt="자몽 캐릭터" className={className} draggable={false}/>;
}
