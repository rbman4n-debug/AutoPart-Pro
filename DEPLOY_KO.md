# Render 배포

Render Blueprint 또는 Docker Web Service를 사용합니다. 무료 플랜을 선택하고 APP_TOKEN은 서버 환경변수에만 16자 이상 임의 문자열로 설정합니다. Blueprint는 이를 자동 생성합니다. DATA_FILE=feed.empty.json을 설정합니다. /health에서 서버 상태를 확인하고 앱에는 HTTPS 주소와 개인 접속 토큰을 입력합니다. 공급처별 인증키는 .env.example 참조. 실제 계약 데이터 및 공급처 인증이 없으면 빈 목록 또는 미설정 안내만 반환합니다. 이 저장소는 API 서버 전용이며 기존 APK UI는 포함하지 않습니다. 키, VIN, 개인 정보는 저장소에 올리지 마세요.
