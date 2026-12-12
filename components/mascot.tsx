// COSMIC 캐릭터. 기본은 얼굴(아바타용), variant="full"은 손 흔드는 전신(첫 화면용), thinking은 노트북으로 일하는 모습.
const FACE = '/cosmic/face.png';
const FULL = '/cosmic/full.png';
const WORKING = '/cosmic/working.png';
const FULL_RATIO = 720 / 446; // 전신 이미지 가로/세로
const WORKING_RATIO = 374 / 266;

export default function Mascot({size = 60, thinking = false, variant = 'face'}: {size?: number; thinking?: boolean; variant?: 'face' | 'full'}) {
  const className = 'mascot mascot-' + variant + (thinking ? ' thinking' : '');
  if (thinking) {
    return <img src={WORKING} width={size} height={Math.round(size / WORKING_RATIO)} alt="일하는 COSMIC" className={className} draggable={false}/>;
  }
  if (variant === 'full') {
    return <img src={FULL} width={Math.round(size * FULL_RATIO)} height={size} alt="COSMIC 캐릭터" className={className} draggable={false}/>;
  }
  return <img src={FACE} width={size} height={size} alt="COSMIC 캐릭터" className={className} draggable={false}/>;
}
