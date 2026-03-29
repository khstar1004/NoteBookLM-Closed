package backend

type infographStyleText struct {
	Name        string
	Description string
}

var infographStyleKorean = map[string]infographStyleText{
	"craft-handmade": {
		Name:        "손그림 종이공예 스타일",
		Description: "손그림과 종이공예 미학, 따뜻하고 유기적인 느낌",
	},
	"claymation": {
		Name:        "클레이메이션 스타일",
		Description: "3D 점토 인형 미학, 스톱모션의 매력",
	},
	"kawaii": {
		Name:        "일본풍 귀여운 스타일",
		Description: "일본식 귀여운 스타일, 큰 눈과 부드러운 색감",
	},
	"storybook-watercolor": {
		Name:        "수채화 동화책 스타일",
		Description: "부드러운 손그림 일러스트, 동화 같은 매력",
	},
	"chalkboard": {
		Name:        "칠판 분필 스타일",
		Description: "칠판 배경에 컬러 분필로 그린 손그림 스타일",
	},
	"cyberpunk-neon": {
		Name:        "사이버펑크 네온 스타일",
		Description: "어두운 배경의 네온 발광 효과, 미래지향적 미학",
	},
	"bold-graphic": {
		Name:        "굵은 만화 스타일",
		Description: "고대비 만화 스타일, 대담한 윤곽과 극적인 시각 효과",
	},
	"aged-academia": {
		Name:        "빈티지 아카데미 스타일",
		Description: "역사 과학 삽화 스타일, 고서 종이 미학",
	},
	"corporate-memphis": {
		Name:        "기업형 플랫 일러스트",
		Description: "평면 벡터 인물과 선명한 기하학 채움",
	},
	"technical-schematic": {
		Name:        "공학 청사진 스타일",
		Description: "공학 도면 느낌의 정밀한 기하학적 선",
	},
	"origami": {
		Name:        "종이접기 스타일",
		Description: "접힌 종이 형태, 기하학적 정밀함",
	},
	"pixel-art": {
		Name:        "픽셀 아트 스타일",
		Description: "복고 8비트 게임 미학",
	},
	"ui-wireframe": {
		Name:        "UI 와이어프레임 스타일",
		Description: "그레이스케일 인터페이스 모형 스타일",
	},
	"subway-map": {
		Name:        "지하철 노선도 스타일",
		Description: "교통 지도 스타일, 컬러 노선과 역",
	},
	"ikea-manual": {
		Name:        "이케아 설명서 스타일",
		Description: "미니멀 선 아트 조립 설명서 스타일",
	},
	"flat-lay": {
		Name:        "플랫 레이 스타일",
		Description: "탑뷰 시점으로 정돈된 물건 배치",
	},
	"lego-bricks": {
		Name:        "레고 블록 스타일",
		Description: "장난감 블록 구성 스타일",
	},
	"lab-blueprint": {
		Name:        "실험실 청사진 스타일",
		Description: "실험실 매뉴얼의 정밀함과 팝아트 색감의 조화",
	},
	"morandi-journal": {
		Name:        "모란디 다이어리 스타일",
		Description: "손그림 낙서 일러스트와 따뜻한 모란디 톤",
	},
	"retro-pop-grid": {
		Name:        "복고 팝 그리드 스타일",
		Description: "1970년대 복고 팝아트, 스위스 그리드와 굵은 검은 선",
	},
	"new-chinese": {
		Name:        "모던 중식 스타일",
		Description: "현대 중식 미학, 전통 요소와 현대 디자인의 융합",
	},
	"vaporwave": {
		Name:        "베이퍼웨이브 스타일",
		Description: "80년대 복고 미래주의, 네온 그라데이션과 향수 감성",
	},
	"retro-oil-painting": {
		Name:        "복고 유화 스타일",
		Description: "고전 유화 질감, 묵직한 붓질과 따뜻한 색조",
	},
	"fresh-watercolor": {
		Name:        "산뜻한 수채화 스타일",
		Description: "가볍고 투명한 수채화 효과, 산뜻하고 자연스러운 색감",
	},
	"minimal-business": {
		Name:        "미니멀 비즈니스 스타일",
		Description: "전문적이고 간결한 기업 스타일, 뚜렷한 위계 구조",
	},
	"fun-cartoon": {
		Name:        "유쾌한 만화 스타일",
		Description: "활기차고 귀여운 만화 일러스트, 밝고 선명한 색감",
	},
	"sci-fi-future": {
		Name:        "SF 미래 스타일",
		Description: "미래 기술감, 홀로그램 효과와 전자 요소",
	},
	"hand-drawn-illustration": {
		Name:        "손그림 일러스트 스타일",
		Description: "따뜻한 손그림 질감, 독특한 예술적 분위기",
	},
	"ink-wash": {
		Name:        "수묵 스타일",
		Description: "전통 수묵화의 분위기, 여백과 운치의 아름다움",
	},
	"japanese-wafu": {
		Name:        "일본 와후 스타일",
		Description: "일본 전통 미학, 와풍 패턴과 은은한 색조",
	},
	"european-vintage": {
		Name:        "유럽 빈티지 스타일",
		Description: "유럽 고전 장식 스타일, 화려하고 우아한 디테일",
	},
	"fashion-magazine": {
		Name:        "패션 매거진 스타일",
		Description: "하이엔드 패션 잡지 레이아웃, 강한 시각적 임팩트",
	},
	"children-picture-book": {
		Name:        "어린이 그림책 스타일",
		Description: "동화 같은 귀여운 일러스트, 따뜻하고 밝은 색감",
	},
	"tropical-vacation": {
		Name:        "트로피컬 휴양 스타일",
		Description: "햇살과 해변의 열대 분위기, 생동감 넘치는 색감",
	},
	"art-deco": {
		Name:        "아르데코 스타일",
		Description: "1920년대 아르데코 스타일, 기하학과 럭셔리의 조화",
	},
	"fluid-gradient": {
		Name:        "유동 그라데이션 스타일",
		Description: "현대적 유동 그라데이션, 부드럽게 흐르는 시각 효과",
	},
	"paper-cut": {
		Name:        "종이 오리기 예술 스타일",
		Description: "입체 종이 오리기 효과, 겹겹이 쌓인 깊이감",
	},
	"memphis": {
		Name:        "멤피스 스타일",
		Description: "80년대 멤피스 디자인, 대담한 기하학과 충돌 색상",
	},
	"grid-gradient": {
		Name:        "그리드 그라데이션 스타일",
		Description: "추상적인 그리드 그라데이션, 현대적 기술 감성",
	},
	"bauhaus": {
		Name:        "바우하우스 스타일",
		Description: "바우하우스 디자인, 기능주의와 기하학 미학",
	},
	"duotone": {
		Name:        "듀오톤 스타일",
		Description: "간결한 2색 디자인, 강렬한 시각 대비",
	},
	"minimal-line": {
		Name:        "미니멀 라인 스타일",
		Description: "간결한 선 디자인, 깔끔하고 정돈된 시각 효과",
	},
	"retro-newspaper": {
		Name:        "복고 신문 스타일",
		Description: "옛날 신문 레이아웃, 향수 어린 인쇄 질감",
	},
	"movie-poster": {
		Name:        "영화 포스터 스타일",
		Description: "극적인 영화 포스터 디자인, 강렬한 시각 효과",
	},
	"music-festival": {
		Name:        "음악 페스티벌 스타일",
		Description: "활기 넘치는 음악 축제 포스터, 역동적 분위기",
	},
	"brutalist": {
		Name:        "브루탈리즘 스타일",
		Description: "대담하고 거친 디자인, 강한 시각적 임팩트",
	},
	"glassmorphism": {
		Name:        "글래스모피즘 스타일",
		Description: "반투명 유리 효과, 현대적인 투명감",
	},
	"neumorphism": {
		Name:        "뉴모피즘 스타일",
		Description: "부드럽게 돌출된 효과, 현대적인 3D 질감",
	},
	"isometric-3d": {
		Name:        "등각 3D 스타일",
		Description: "등각 시점의 3D 그래픽, 현대적인 입체감",
	},
	"collage-journal": {
		Name:        "콜라주 다이어리 스타일",
		Description: "스크랩북 콜라주 효과, 수공예적 감성",
	},
	"abstract-gradient": {
		Name:        "추상 그라데이션 스타일",
		Description: "추상 예술 그라데이션, 몽환적 흐름감",
	},
	"retro-travel": {
		Name:        "복고 여행 스타일",
		Description: "옛날 여행 포스터, 향수 어린 모험 감성",
	},
	"botanical-garden": {
		Name:        "식물 정원 스타일",
		Description: "자연 식물 일러스트, 싱그러운 정원 분위기",
	},
	"geometric-abstract": {
		Name:        "기하학 추상 스타일",
		Description: "기하학 도형 예술, 현대 추상 미학",
	},
	"retro-arcade": {
		Name:        "복고 아케이드 스타일",
		Description: "80년대 아케이드 게임 미학, 향수 어린 게임 감성",
	},
	"luxury-gold": {
		Name:        "럭셔리 골드 스타일",
		Description: "고급스러운 황금 디자인, 품격 있는 분위기",
	},
	"sports-competition": {
		Name:        "스포츠 경쟁 스타일",
		Description: "역동적인 스포츠 스타일, 에너지 넘치는 경쟁 감성",
	},
	"manga-japanese": {
		Name:        "일본 만화 스타일",
		Description: "일본 만화 미학, 역동적인 선과 속도감",
	},
	"woodcut": {
		Name:        "목판화 스타일",
		Description: "전통 목판 인쇄 효과, 소박한 예술 감성",
	},
	"sticker-bomb": {
		Name:        "스티커 봄 스타일",
		Description: "빽빽한 스티커 장식, 스트리트 트렌드 감성",
	},
	"zen-minimal": {
		Name:        "선 미니멀 스타일",
		Description: "동양적 선의 미학, 고요하고 간결한 아름다움",
	},
	"diner-50s": {
		Name:        "50년대 다이너 스타일",
		Description: "미국 50년대 복고 식당, 향수 어린 로큰롤 분위기",
	},
	"space-cosmos": {
		Name:        "우주 코스모스 스타일",
		Description: "우주 별하늘 테마, 신비롭고 광활한 느낌",
	},
	"retro-futurism": {
		Name:        "레트로 퓨처리즘 스타일",
		Description: "60년대 미래주의, 원자 시대 미학",
	},
	"new-yorker": {
		Name:        "뉴요커 스타일",
		Description: "뉴요커 잡지 삽화 스타일, 우아한 풍자",
	},
	"low-poly": {
		Name:        "로우 폴리 스타일",
		Description: "기하학적 다각형 예술, 현대적 디지털 감성",
	},
	"ukiyo-e": {
		Name:        "우키요에 스타일",
		Description: "일본 우키요에 예술, 전통 동양 미학",
	},
	"swiss-international": {
		Name:        "스위스 국제 스타일",
		Description: "스위스 그래픽 디자인, 그리드와 산세리프 글꼴",
	},
	"art-nouveau": {
		Name:        "아르누보 스타일",
		Description: "19세기 아르누보 운동, 자연 곡선과 장식",
	},
	"neo-noir": {
		Name:        "네오 누아르 스타일",
		Description: "누아르 영화와 네온 조명, 도시의 밤 분위기",
	},
	"bohemian": {
		Name:        "보헤미안 스타일",
		Description: "자유분방한 보헤미안 스타일, 예술적이고 로맨틱한 감성",
	},
	"poster-propaganda": {
		Name:        "프로파간다 포스터 스타일",
		Description: "복고 선전 포스터, 강렬한 시각적 호소력",
	},
	"grunge": {
		Name:        "그런지 스타일",
		Description: "낡고 마모된 효과, 반항적이고 비주류적인 미학",
	},
	"knolling": {
		Name:        "정렬 진열 스타일",
		Description: "물건을 위에서 바라본 각도로 깔끔하게 정렬한 구성",
	},
	"lego-brick": {
		Name:        "레고 블록 스타일",
		Description: "장난감 블록으로 구성한 구조적인 스타일",
	},
	"pop-laboratory": {
		Name:        "팝 아트 실험실 스타일",
		Description: "실험실 매뉴얼의 정밀함과 팝아트 색감을 결합한 스타일",
	},
	"chinese-guochao": {
		Name:        "신중식 국조 스타일",
		Description: "현대 중식 미학과 전통 요소, 현대 디자인의 융합",
	},
	"vintage-oil-painting": {
		Name:        "복고 유화 스타일",
		Description: "고전 유화 질감과 두터운 붓질, 따뜻한 색조",
	},
	"scifi-future": {
		Name:        "SF 미래 스타일",
		Description: "미래 기술감, 홀로그램 효과와 전자 요소",
	},
	"chinese-ink-wash": {
		Name:        "국풍 수묵 스타일",
		Description: "전통 수묵화의 분위기, 여백과 운치의 아름다움",
	},
	"childrens-book": {
		Name:        "어린이 그림책 스타일",
		Description: "동화 같은 귀여운 삽화와 따뜻하고 밝은 색감",
	},
	"gradient-fluid": {
		Name:        "유동 그라데이션 스타일",
		Description: "현대적인 유체 그라데이션, 부드럽게 흐르는 시각 효과",
	},
	"memphis-design": {
		Name:        "멤피스 디자인 스타일",
		Description: "80년대 멤피스 디자인, 대담한 기하학과 충돌 색상",
	},
	"gradient-mesh": {
		Name:        "메시 그라데이션 스타일",
		Description: "추상적인 메시 그라데이션, 현대적 기술 감성",
	},
	"minimalist-line": {
		Name:        "미니멀 라인 스타일",
		Description: "간결한 선 디자인, 깔끔하고 정돈된 시각 효과",
	},
	"collage-scrapbook": {
		Name:        "콜라주 스크랩북 스타일",
		Description: "스크랩북 콜라주 효과, 손작업 같은 예술 감성",
	},
	"gradient-abstract": {
		Name:        "추상 그라데이션 스타일",
		Description: "추상 예술과 그라데이션이 만난 몽환적 흐름감",
	},
	"vintage-travel": {
		Name:        "복고 여행 스타일",
		Description: "옛날 여행 포스터, 향수 어린 모험 감성",
	},
	"luxe-gold": {
		Name:        "럭셔리 골드 스타일",
		Description: "고급스러운 금색 디자인, 품격 있는 분위기",
	},
	"sports-athletic": {
		Name:        "스포츠 애슬레틱 스타일",
		Description: "역동적인 스포츠 무드, 에너지 넘치는 경기 감성",
	},
	"comic-manga": {
		Name:        "일본 만화 스타일",
		Description: "일본 만화 미학, 역동적인 선과 속도감",
	},
	"woodcut-print": {
		Name:        "목판 인쇄 스타일",
		Description: "전통 목판 인쇄 효과, 소박한 예술 감성",
	},
	"retro-50s-diner": {
		Name:        "50년대 다이너 스타일",
		Description: "1950년대 미국 복고 식당, 향수 어린 로큰롤 분위기",
	},
	"outer-space": {
		Name:        "우주 공간 스타일",
		Description: "우주 별하늘 테마, 신비롭고 광활한 느낌",
	},
	"retro-future": {
		Name:        "레트로 퓨처 스타일",
		Description: "60년대 미래주의, 원자 시대 미학",
	},
	"neon-noir": {
		Name:        "네온 누아르 스타일",
		Description: "누아르 영화와 네온 조명, 도시의 밤 분위기",
	},
	"boho-chic": {
		Name:        "보헤미안 시크 스타일",
		Description: "자유분방한 보헤미안 감성, 예술적이고 로맨틱한 분위기",
	},
	"propaganda-poster": {
		Name:        "선전 포스터 스타일",
		Description: "복고 선전 포스터, 강렬한 시각적 호소력",
	},
	"grunge-distressed": {
		Name:        "그런지 디스트레스 스타일",
		Description: "낡고 마모된 효과, 반항적이고 비주류적인 미학",
	},
}

func localizeInfographStyle(style InfographStyle) InfographStyle {
	if meta, ok := infographStyleKorean[style.ID]; ok {
		style.Name = meta.Name
		style.Description = meta.Description
	}
	return style
}
