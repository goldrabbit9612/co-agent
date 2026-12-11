# 자몽 공통 커넥터 서버 배포 안내

확인일: 2026-12-12 (한국 시간)

기존 자몽 웹앱과 호스팅은 그대로 두고, 외부 서비스 통신·계정 보관·예약 실행을 이 서버에서 처리합니다. **현재는 실행 코드와 배포 설정을 준비한 상태이며, 실제 서버 생성·배포·사용자 계정 연결은 아직 하지 않았습니다.**

## 현재 환경과 추천

현재 연결된 도구에서 자몽 Sites 환경은 확인되었지만, 이 서비스를 상시 실행할 VM·SSH 배포 환경은 확인되지 않았습니다. 연결된 Supabase 프로젝트 3개는 모두 비활성 상태입니다. 기존 서버가 없다는 뜻은 아니며, 이번 작업에서 접근 가능한 상시 실행 서버가 없다는 뜻입니다.

**선택한 시작 구성: AWS Lightsail 서울, Ubuntu 24.04 LTS, IPv4 포함 2GB 플랜(월 US$12).** 초기에는 한 대에서 HTTPS API·SQLite 보관함·예약 실행기를 함께 운영합니다. 여러 서비스의 동시 작업이 늘면 4GB 플랜으로 확장합니다. 아래 용량은 이 앱의 초기 사내용 운영을 위한 설계 판단이며 동시 사용자 성능 보장은 아닙니다.

| 선택 | 사양 | 기본 요금 | 판단 |
| --- | --- | --- | --- |
| 선택한 시작 사양 | 2 vCPU · RAM 2GB · SSD 60GB · IPv4 | US$12/월 | 네이버메일 및 소수 커넥터 시험 운영 |
| 확장 권장 사양 | 2 vCPU · RAM 4GB · SSD 80GB · IPv4 | US$24/월 | 여러 서비스와 예약 업무를 추가할 운영 환경 |
| 대안: Railway Pro | 싱가포르 · 사용량 기반 컨테이너 + 영구 볼륨 | 월 최소 US$20, 초과 사용량 별도 | OS 관리 부담이 작고 연결된 배포 도구를 추가할 수 있음. 서울 리전은 없음 |

Lightsail 요금은 [공식 번들 표](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-bundles.html), 서울 지원은 [리전 목록](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-regions-and-availability-zones-in-amazon-lightsail.html)에서 확인했습니다. 세금·환율·도메인·초과 트래픽은 별도입니다. [스냅샷은 저장량 GB당 월 US$0.05](https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-snapshots.html)이며, [인스턴스에 연결된 고정 IP는 별도 요금이 없습니다](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-static-ip-addresses-in-amazon-lightsail.html). AI 모델 API 사용료는 이 서버 요금에 포함되지 않습니다.

Railway는 [Pro 이상만 SMTP를 허용](https://docs.railway.com/networking/outbound-networking)하므로 Hobby 플랜은 요구사항에 맞지 않습니다. [Pro는 월 US$20의 사용량이 포함된 최소 요금](https://railway.com/pricing)이며, [아시아 리전은 싱가포르](https://docs.railway.com/deployments/regions)입니다. 국내 서버 위치와 고정 비용을 우선하면 Lightsail을 선택합니다. Vultr도 [SMTP 465/587을 허용](https://docs.vultr.com/support/products/compute/instances/why-is-smtp-blocked)하지만, 이번 문서에서는 공식 가격표를 안정적으로 확인한 Lightsail로 설정을 통일했습니다.

## 대표님이 준비할 부분

1. [AWS 계정](https://aws.amazon.com/)을 회사 명의로 만들고 결제 수단·본인 확인을 완료합니다. 기존 회사 AWS 계정이 있다면 새로 만들 필요는 없습니다.
2. [Lightsail 콘솔](https://lightsail.aws.amazon.com/)에서 **인스턴스 생성 → 서울 → Linux/Unix → OS only → Ubuntu 24.04 LTS → IPv4 포함 US$12 플랜(2GB)**을 선택합니다. 이름 예시는 `jamong-connectors`입니다. 동시 실행량이 늘면 US$24 플랜(4GB)으로 확장할 수 있습니다.
3. 인스턴스에 고정 IP를 연결합니다. 회사가 소유한 도메인의 새 하위 도메인(예: `connectors.회사도메인`)에 A 레코드로 이 IP를 등록합니다. 기존 자몽 주소는 바뀌지 않습니다. 도메인이 없다면 별도 구입 또는 Railway가 제공하는 HTTPS 도메인을 선택할 수 있습니다.
4. 배포 담당자에게 서버 IP, 선택한 하위 도메인, 접근 가능한 배포 환경을 알려줍니다. AWS 루트 비밀번호·비밀키를 채팅으로 보내지 않습니다. 회사의 기존 배포 계정이나 일시적인 배포용 SSH 공개키 등록 방식으로 접근을 연결합니다.

계정·결제·서버가 준비되면 아래 설치, TLS, 암호화 키 생성, 자몽 서버 설정, 실제 연결 검증을 이어서 진행할 수 있습니다. 서버 구매나 플랜 결제는 아직 수행하지 않았습니다.

## 네트워크와 실행 구조

- 외부 공개: HTTPS 443, 인증서 발급/갱신 및 HTTPS 이동용 HTTP 80.
- SSH 22: 관리자 IP로 제한합니다. IPv6를 쓰면 IPv6 방화벽도 별도로 설정합니다.
- 커넥터 내부 HTTP 8080, SQLite 및 비밀 파일은 인터넷에 공개하지 않습니다.
- 외부로 나가는 통신: HTTPS 443, IMAP TLS 993, 필요한 서비스의 SMTP TLS 465 또는 STARTTLS 587, DNS 및 시간 동기화.
- 메일 서버를 직접 운영하는 것이 아니므로 **수신용 993/465/587 포트를 열 필요가 없습니다.** 네이버 등 제공자의 서버에 클라이언트로 접속합니다.
- [Lightsail 방화벽은 인바운드를 제어하고 아웃바운드는 허용](https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-firewall-and-port-mappings-in-amazon-lightsail.html)합니다. 별도 OS 방화벽을 적용한다면 위 아웃바운드를 유지합니다. [기본 제한 대상은 SMTP 25번](https://repost.aws/knowledge-center/lightsail-port-25-throttle)이며 이번 설계는 25번을 사용하지 않습니다.

컨테이너는 `restart: unless-stopped`로 재부팅 후 다시 실행됩니다. 예약 실행기는 브라우저와 무관하게 서버 안에서 동작합니다. 단일 VM 구성은 상시 실행용이며, 하드웨어 장애·배포 중단까지 없애는 고가용성 이중화 구성은 아닙니다. 현재 SQLite 구성에서는 **서버 한 대·프로세스 한 개**로 실행합니다.

## 설치와 시작 (배포 담당자용)

아래는 위에서 만든 Ubuntu 서버에서 수행할 절차입니다. 소스의 `mail-bridge` 디렉터리를 `/opt/jamong-connector/app`에 전달합니다. 실제 비밀 파일이나 기존 데이터 디렉터리를 소스에 넣지 않습니다.

### 빠른 설치: 준비 후 한 명령

전제: **실제 도메인 A 레코드가 이 서버의 고정 IPv4만 가리키고**, Lightsail 인바운드 **80/443**이 열려 있어야 합니다. 프록시 DNS를 쓰면 최초 설치 시 DNS 전용으로 둡니다. 코드를 서버에 풀어 놓은 뒤, `mail-bridge` 디렉터리(또는 커넥터 단독 압축본의 최상위 디렉터리)에서 실제 도메인으로 실행합니다.

```sh
sudo bash ./deploy/bootstrap-ubuntu.sh connectors.실제회사도메인
```

스크립트는 Docker가 없을 때만 공식 서명 APT 저장소에서 설치하고, 기존 Docker가 있으면 재사용합니다. Compose가 없으면 해당 플러그인만 설치합니다. 충돌 패키지를 자동 제거하지 않습니다. 키는 root 전용 `0600` 파일에 생성하며 화면에 출력하지 않습니다. 기존 키·DB·도메인 설정을 덮어쓰지 않으므로 같은 명령으로 재시도할 수 있습니다. 기존 데이터는 있는데 키가 없거나 기존 도메인과 입력이 다르면 중지합니다.

서버의 공인 IPv4와 DNS를 비교한 뒤 컨테이너 빌드·시작·HTTPS 상태 확인까지 진행합니다. 방화벽·AWS 계정·DNS 레코드를 자동으로 바꾸지는 않습니다. 서버 연결 후 실행할 설치 파일이며, 현재 개발 환경에서는 실행하지 않았습니다. 아래 수동 절차는 문제를 점검하거나 직접 설치할 때 사용하는 같은 설정입니다.

### 1. Docker 설치 및 디렉터리 준비

[Docker 공식 Ubuntu 설치 절차](https://docs.docker.com/engine/install/ubuntu/)에 따라 Docker Engine과 Compose 플러그인을 설치하고 `docker compose version`을 확인합니다. Docker 서비스를 부팅 시 켭니다.

```sh
sudo systemctl enable --now docker
sudo install -d -m 700 /etc/jamong-connector
sudo install -d -o 1000 -g 1000 -m 700 /opt/jamong-connector/data
sudo install -d -m 700 /opt/jamong-connector/backups
sudo install -d -m 755 /opt/jamong-connector/app
```

### 2. 키 생성

배포 호스트에서만 실행합니다. 키를 화면에 출력하지 않고 root 전용 파일로 저장하며, 파일이 이미 있으면 덮어쓰지 않습니다. `BRIDGE_KEY`는 자몽과의 API 인증용이고 `CONNECTOR_VAULT_KEY`는 계정 인증정보 암호화용으로 서로 다릅니다.

```sh
sudo python3 - <<'PY'
import base64, os, secrets
path = '/etc/jamong-connector/server.env'
fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(fd, 'w') as output:
    output.write('BRIDGE_KEY=' + secrets.token_urlsafe(48) + '\n')
    output.write('CONNECTOR_VAULT_KEY=' + base64.b64encode(secrets.token_bytes(32)).decode() + '\n')
PY
sudoedit /etc/jamong-connector/public.env
```

`public.env`에는 본인이 소유한 실제 도메인을 한 줄로 입력합니다. 예시 도메인 그대로 배포하지 않습니다.

```dotenv
CONNECTOR_HOST=connectors.your-company.example
```

암호화 키는 회사 비밀 관리 도구에 따로 보관합니다. 키를 잃으면 백업 DB의 인증정보도 복호화할 수 없습니다. 키 값을 임의로 교체하면 기존 연결이 깨지므로 키 변경은 별도 재암호화 절차로 진행합니다.

### 3. 빌드·시작

```sh
cd /opt/jamong-connector/app
sudo ./deploy/manage.sh build
sudo ./deploy/manage.sh up -d
sudo ./deploy/manage.sh ps
```

`deploy/compose.yaml`은 `/opt/jamong-connector/data`를 컨테이너 `/data`에 마운트합니다. 프로그램 코드는 읽기 전용, 프로세스는 일반 사용자로 실행됩니다. Caddy가 도메인과 DNS·포트 조건을 확인해 인증서를 발급하고 갱신합니다. [Caddy 자동 HTTPS 조건](https://caddyserver.com/docs/automatic-https)을 따릅니다. 프록시는 요청 본문과 Authorization 헤더를 접근 로그에 남기지 않습니다.

DNS 등록이 끝난 실제 주소로 다음을 확인합니다.

```sh
curl --fail --silent --show-error https://connectors.your-company.example/healthz
```

정상 결과는 `{"ok":true}`입니다. 이 결과는 서버가 실행 중이라는 뜻이며 네이버 계정 인증 성공을 뜻하지는 않습니다. 운영 환경에서 `-k`로 TLS 검증을 끄지 않습니다.

### 4. 자몽 연결

기존 자몽 서버의 **비밀 환경 변수**에 `CONNECTOR_URL=https://실제도메인`과 `CONNECTOR_KEY=<서버의 BRIDGE_KEY>`를 등록합니다. 여러 커넥터를 담는 공통 서버 주소입니다. 예전 `NAVER_MAIL_BRIDGE_URL`·`NAVER_MAIL_BRIDGE_KEY` 이름은 호환용으로만 남겨 둡니다. `CONNECTOR_VAULT_KEY`는 커넥터 서버에만 둡니다. 키를 `NEXT_PUBLIC_` 변수·프런트엔드 소스·채팅에 넣지 않습니다.

연결창고에서 네이버메일을 열어 앱 비밀번호와 조회 권한으로 검증합니다. 실제 로그인 성공 후 채팅의 원래 메일 개수 요청을 재개합니다. 발송은 별도 기능·권한 승인 없이 실행하지 않습니다. 등록 가능한 브랜드가 많더라도, 해당 서비스의 실사용 어댑터가 구현·인증되어야 실제 업무가 가능합니다.

## 백업·복구·업데이트

- Lightsail 자동 스냅샷을 활성화합니다. DB 일관성이 중요한 별도 백업은 `sudo ./deploy/backup.sh`로 만듭니다. 이 스크립트는 커넥터만 잠깐 멈추고 데이터 디렉터리를 보관한 후 다시 시작합니다. 예약 업무가 적은 시간대에 실행합니다.
- 백업을 다른 저장 위치에 복제하고 보존 기간을 정합니다. 기본 스크립트는 자동 업로드나 오래된 파일 삭제를 하지 않습니다. 로컬 디스크만의 백업은 서버 자체 장애를 대비하지 못합니다.
- 암호화된 DB와 복호화 키를 같은 백업 묶음에 넣지 않습니다. 회사 비밀 보관함의 키 복구 절차도 확인합니다.
- 복구는 커넥터를 정지한 뒤 `/opt/jamong-connector/data`를 백업 시점으로 복원하고 소유자를 `1000:1000`으로 맞춘 다음 같은 암호화 키로 시작합니다. 복구 시험은 별도 디렉터리/서버에서 먼저 합니다.
- 업데이트는 변경 소스를 전달한 후 `sudo ./deploy/manage.sh build`와 `sudo ./deploy/manage.sh up -d`로 적용합니다. 기존 `/data`와 비밀 환경 파일을 유지합니다. Docker 이미지와 OS 보안 업데이트도 관리합니다.
- `/healthz` 장애 알림, 메모리/디스크 사용량, 예약 실패 기록을 관찰합니다. 메일 인증정보·본문·요청 원문을 모니터링 로그에 추가하지 않습니다.

배포 완료 기준은 HTTPS 접속, 무인 재시작, 암호화 저장과 사용자 분리, 실제 계정 연결, 조회 결과, 예약 1회 실행, 연결 해제 후 실행 차단, 백업 복구 확인입니다. 아직 운영 서버가 없으므로 이 문서의 운영 검증은 미완료입니다.
