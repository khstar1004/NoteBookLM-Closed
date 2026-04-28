package backend

import (
	"embed"
	"fmt"
	"strings"
)

//go:embed prompt/*.md
var promptFS embed.FS

func mustPromptFile(name string) string {
	data, err := promptFS.ReadFile("prompt/" + name)
	if err != nil {
		panic(fmt.Sprintf("missing embedded prompt file %q: %v", name, err))
	}
	return string(data)
}

func renderPromptFile(name string, values map[string]string) string {
	text := mustPromptFile(name)
	for key, value := range values {
		text = strings.ReplaceAll(text, "{{"+key+"}}", value)
	}
	return text
}

func translatePrompt(text string) string {
	replacements := []struct {
		old string
		new string
	}{
		{"반드시 한국어로 답변해 주세요.", "반드시 한국어로 답변해 주세요."},
		{"한국어로 답변해 주세요.", "한국어로 답변해 주세요."},
		{"출처 언어와 상관없이 반드시 한국어로 답변해 주세요. 결과를 ```markdown 코드 블록으로 감싸지 마세요.", "출처 언어와 상관없이 반드시 한국어로 답변해 주세요. 결과를 ```markdown 코드 블록으로 감싸지 마세요."},
		{"출처 언어와 상관없이 반드시 한국어로 답변해 주세요.", "출처 언어와 상관없이 반드시 한국어로 답변해 주세요."},
		{"결과를 ```markdown 코드 블록으로 감싸지 마세요.", "결과를 ```markdown 코드 블록으로 감싸지 마세요."},
		{"슬라이드 내용은 한국어를 사용하세요. 플레이스홀더도 한국어를 유지하세요.", "슬라이드 내용은 한국어를 사용하세요. 플레이스홀더도 한국어를 유지하세요."},
		{"대화 요약", "대화 요약"},
		{"대화 기록", "대화 기록"},
		{"참고 자료", "참고 자료"},
		{"사용자 질문", "사용자 질문"},
		{"답변 요구사항", "답변 요구사항"},
		{"반드시 한국어로 답변해 주세요: 원본 자료의 언어와 상관없이", "반드시 한국어로 답변해 주세요: 원본 자료의 언어와 상관없이"},
		{"마크다운 코드 블록으로 감싸지 말고 텍스트를 직접 출력해 주세요", "마크다운 코드 블록으로 감싸지 말고 텍스트를 직접 출력해 주세요"},
		{"사용자의 주요 요구와 목표", "사용자의 주요 요구와 목표"},
		{"논의된 핵심 주제와 토픽", "논의된 핵심 주제와 토픽"},
		{"중요한 결정이나 결론", "중요한 결정이나 결론"},
		{"할 일이나 실행 항목", "할 일이나 실행 항목"},
		{"참고한 주요 출처나 자료", "참고한 주요 출처나 자료"},
		{"첫 번째 심층 질문", "첫 번째 심층 질문"},
		{"두 번째 심층 질문", "두 번째 심층 질문"},
		{"세 번째 심층 질문", "세 번째 심층 질문"},
		{"노트북 개요 텍스트", "노트북 개요 텍스트"},
		{"노트북 개요 생성", "노트북 개요 생성"},
		{"심층 질문 생성", "심층 질문 생성"},
		{"원본 자료", "원본 자료"},
		{"작업 요구사항", "작업 요구사항"},
		{"출력 형식", "출력 형식"},
	}

	for _, r := range replacements {
		text = strings.ReplaceAll(text, r.old, r.new)
	}
	return text
}

// getTransformationPrompt returns the prompt template for each transformation type
func getTransformationPrompt(transformType string) string {
	return getTransformationPromptWithStyle(transformType, "")
}

// getTransformationPromptWithStyle returns the prompt template with optional style parameter
func getTransformationPromptWithStyle(transformType string, style string) string {
	var prompt string
	switch transformType {
	case "summary":
		prompt = summaryPrompt()

	case "faq":
		prompt = faqPrompt()

	case "study_guide":
		prompt = studyGuidePrompt()

	case "outline":
		prompt = outlinePrompt()

	case "podcast":
		prompt = podcastPrompt()

	case "timeline":
		prompt = timelinePrompt()

	case "glossary":
		prompt = glossaryPrompt()

	case "quiz":
		prompt = quizPrompt()

	case "mindmap":
		prompt = mindmapPrompt()

	case "infograph":
		prompt = infographPromptWithStyle(style)

	case "ppt":
		prompt = pptPrompt(style)

	case "hwp_document":
		prompt = hwpDocumentPrompt()

	case "custom":
		prompt = customPrompt()

	case "insight":
		prompt = insightPrompt()

	case "data_table":
		prompt = dataTablePrompt()

	case "data_chart":
		prompt = dataChartPrompt()

	default:
		prompt = defaultPrompt()
	}
	return translatePrompt(prompt)
}

func sourceGroundingPrompt() string {
	return mustPromptFile("common_grounding.md")
}

func writtenArtifactQualityPrompt() string {
	return mustPromptFile("common_written_artifact.md")
}

func hwpPublicOfficialTemplatePrompt() string {
	return mustPromptFile("hwp_public_official_template.md")
}

func hwpMilitaryTemplatePrompt() string {
	return mustPromptFile("hwp_military_template.md")
}

func hwpTemplateContractPrompt() string {
	return strings.Join([]string{
		hwpPublicOfficialTemplatePrompt(),
		hwpMilitaryTemplatePrompt(),
	}, "\n\n")
}

func learningArtifactQualityPrompt() string {
	return mustPromptFile("common_learning_artifact.md")
}

func audioScriptQualityPrompt() string {
	return mustPromptFile("common_audio_script.md")
}

func dataArtifactQualityPrompt() string {
	return mustPromptFile("common_data_artifact.md")
}

func summaryPrompt() string {
	return renderPromptFile("summary.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
		"written_quality":  writtenArtifactQualityPrompt(),
	})
}

func faqPrompt() string {
	return renderPromptFile("faq.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
		"written_quality":  writtenArtifactQualityPrompt(),
	})
}

func studyGuidePrompt() string {
	return renderPromptFile("study_guide.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
		"learning_quality": learningArtifactQualityPrompt(),
	})
}

func outlinePrompt() string {
	return renderPromptFile("outline.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
		"written_quality":  writtenArtifactQualityPrompt(),
	})
}

func hwpDocumentPrompt() string {
	return renderPromptFile("hwp_document.md", map[string]string{
		"source_grounding":      sourceGroundingPrompt(),
		"written_quality":       writtenArtifactQualityPrompt(),
		"hwp_template_contract": hwpTemplateContractPrompt(),
	})
}

func podcastPrompt() string {
	return renderPromptFile("podcast.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
		"audio_quality":    audioScriptQualityPrompt(),
	})
}

func timelinePrompt() string {
	return renderPromptFile("timeline.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
		"data_quality":     dataArtifactQualityPrompt(),
	})
}

func glossaryPrompt() string {
	return renderPromptFile("glossary.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
		"learning_quality": learningArtifactQualityPrompt(),
	})
}

func quizPrompt() string {
	return renderPromptFile("quiz.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
		"learning_quality": learningArtifactQualityPrompt(),
	})
}

func mindmapPrompt() string {
	return mustPromptFile("mindmap.md")
}

func infographPrompt() string {
	return renderPromptFile("infograph.md", map[string]string{
		"design_context_contract": designContextContractPrompt(),
		"design_reference_bundle": designPromptReferenceBundle(),
	})
}

func infographPromptWithStyle(styleID string) string {
	style := localizeInfographStyle(GetInfographStyle(styleID))
	return renderPromptFile("infograph_styled.md", map[string]string{
		"style_name":              style.Name,
		"style_prompt":            style.Prompt,
		"design_context_contract": designContextContractPrompt(),
		"design_reference_bundle": designPromptReferenceBundle(),
	})
}

func designPromptReferenceBundle() string {
	return strings.Join([]string{
		brandAssetProtocolPrompt(),
		visualCraftContractPrompt(),
		antiAISlopBlacklistPrompt(),
		referenceCoveragePrompt(),
		designGenerationWorkflowPrompt(),
		designVariationWorkflowPrompt(),
		designPhilosophyLibraryPrompt(),
		outputSceneTemplatePrompt(),
		scaleAndLegibilityPrompt(),
		designCritiqueRubricPrompt(),
		infographSceneGrammarPrompt(),
		pptSceneGrammarPrompt(),
	}, "\n\n")
}

func referenceCoveragePrompt() string {
	return mustPromptFile("reference_coverage.md")
}

func designContextContractPrompt() string {
	return mustPromptFile("design_context_contract.md")
}

func brandAssetProtocolPrompt() string {
	return mustPromptFile("brand_asset_protocol.md")
}

func visualCraftContractPrompt() string {
	return mustPromptFile("visual_craft_contract.md")
}

func antiAISlopBlacklistPrompt() string {
	return mustPromptFile("anti_ai_slop.md")
}

func designGenerationWorkflowPrompt() string {
	return mustPromptFile("design_generation_workflow.md")
}

func designVariationWorkflowPrompt() string {
	return mustPromptFile("design_variation_workflow.md")
}

func designPhilosophyLibraryPrompt() string {
	return mustPromptFile("design_philosophy_library.md")
}

func outputSceneTemplatePrompt() string {
	return mustPromptFile("output_scene_templates.md")
}

func scaleAndLegibilityPrompt() string {
	return mustPromptFile("scale_legibility.md")
}

func designCritiqueRubricPrompt() string {
	return mustPromptFile("design_critique_rubric.md")
}

func pptSceneGrammarPrompt() string {
	return mustPromptFile("ppt_scene_grammar.md")
}

func pptHTMLQualityGatePrompt() string {
	return mustPromptFile("ppt_html_quality_gate.md")
}

func pptDeckDesignReferencePrompt() string {
	return strings.TrimSpace(`
## 슬라이드 덱 디자인 레퍼런스 적용 규칙
- HTML이 원본 산출물입니다. PDF/PPTX는 나중의 파생물이라고 가정하고, 최종 HTML/CSS 자체가 완성된 슬라이드 작품이어야 합니다.
- 텍스트를 안전한 고정 목록 구조에 끼워 넣지 마세요. 각 장은 이 장의 내용에 맞는 독립적인 장면, 그리드, 시각 주인공을 직접 설계해야 합니다.
- 먼저 덱 시스템을 유지하세요: 최대 2개 배경 계열, 2개 이하 글꼴 역할, 반복되는 masthead/footer 또는 레일, 일관된 번호/출처 규칙을 사용합니다.
- 하지만 모든 장이 같은 모양이면 실패입니다. 표지, 구조도, 대형 숫자, 타임라인, 증빙 보드, 비교 매트릭스, 큰 인용/선언, 결론 장면을 의도적으로 순환시키세요.
- 한 장에는 1개 핵심 메시지와 2~4개 보조점만 둡니다. 5개 이상을 같은 크기 카드로 나열하지 말고, 핵심만 크게 만들고 나머지는 작은 배경 힌트로 낮추세요.
- 시각 주인공을 반드시 하나 정하세요: 거대한 타이포그래피, 문서 스택, 지도/좌표 그리드, 데이터 축, before/after 비교, 시스템 노드맵, 대형 인용문, 표/차트 플레이스홀더 중 하나입니다.
- 스케일을 지키세요. 제목은 60~120px 체감, 히어로 문자는 140px 이상 가능, 본문은 24px 미만처럼 보이면 실패입니다.
- 공간 호흡을 남기세요. 정보가 많아도 꽉 채운 표가 아니라 주인공, 보조 근거, 출처 레일의 위계를 나눠야 합니다.
- 화면에 포맷 문자열이나 내부 오류 문구를 절대 쓰지 마세요. %d, %s, %!d(BADINDEX), %!s(MISSING), BADINDEX 같은 문자열은 페이지 번호나 라벨로 쓰면 실패입니다.
- 레퍼런스 이름, 제작 메모, 설계 설명은 화면에 노출하지 말고 디자인 판단으로만 반영하세요.
`)
}

func pptPresentationComponentLibraryPrompt() string {
	return mustPromptFile("ppt_component_library.md")
}

func pptPresentationElementLibraryPrompt() string {
	return mustPromptFile("ppt_element_library.md")
}

type pptHTMLSlidePlan struct {
	Role       string
	Layout     string
	VisualLead string
	Density    string
	Rhythm     string
}

type pptHTMLDeckPlan struct {
	Title        string              `json:"deck_title"`
	Audience     string              `json:"audience"`
	Thesis       string              `json:"deck_thesis"`
	StoryArc     string              `json:"story_arc"`
	DesignSystem string              `json:"design_system"`
	SourceDigest []string            `json:"source_digest"`
	KeyFacts     []string            `json:"key_facts"`
	Slides       []pptHTMLSlideBrief `json:"slides"`
}

type pptHTMLSlideBrief struct {
	Number          int      `json:"number"`
	Role            string   `json:"role"`
	Title           string   `json:"title"`
	CoreMessage     string   `json:"core_message"`
	SpeakerTakeaway string   `json:"speaker_takeaway"`
	Evidence        []string `json:"evidence"`
	SourceAnchors   []string `json:"source_anchors"`
	ContentBudget   string   `json:"content_budget"`
	VisualLead      string   `json:"visual_lead"`
	VisualHierarchy string   `json:"visual_hierarchy"`
	LayoutHint      string   `json:"layout_hint"`
	Transition      string   `json:"transition"`
	Avoid           string   `json:"avoid"`
}

func pptHTMLSlidePlanFor(slideNumber, totalSlides int) pptHTMLSlidePlan {
	if slideNumber <= 1 {
		return pptHTMLSlidePlan{
			Role:       "cover",
			Layout:     "poster cover / typographic identity",
			VisualLead: "one oversized title block plus one symbolic motif from the source, such as an archival seal, command mark, document stack, map grid, data axis, or typographic monogram",
			Density:    "very low density; one headline, one supporting line, and up to two metadata chips",
			Rhythm:     "open the deck with a visually decisive scene, not a table of contents",
		}
	}
	if totalSlides > 1 && slideNumber == totalSlides {
		return pptHTMLSlidePlan{
			Role:       "end",
			Layout:     "closing statement / visual resolution",
			VisualLead: "one closing claim or conclusion supported by a quiet evidence rail or symbolic final mark",
			Density:    "low density; one final statement and one restrained support line",
			Rhythm:     "finish with a designed conclusion, never a generic thank-you slide",
		}
	}

	switch (slideNumber - 2) % 6 {
	case 0:
		return pptHTMLSlidePlan{
			Role:       "system map",
			Layout:     "editorial atlas / architecture map",
			VisualLead: "a large structural diagram that shows how the main actors, documents, dates, or concepts relate",
			Density:    "medium density; one headline, one short lead, and three to four labeled nodes",
			Rhythm:     "after the cover, reveal the structure of the topic instead of repeating the title style",
		}
	case 1:
		return pptHTMLSlidePlan{
			Role:       "fact",
			Layout:     "large fact / key claim poster",
			VisualLead: "one oversized number, date, legal phrase, rank, claim, or keyword taken from the sources",
			Density:    "low to medium density; the fact is the visual protagonist, with at most two supporting captions",
			Rhythm:     "break the grid with a large typographic moment",
		}
	case 2:
		return pptHTMLSlidePlan{
			Role:       "timeline",
			Layout:     "temporal axis / transition sequence",
			VisualLead: "three to five dated milestones on a single strong axis with compact annotations",
			Density:    "medium density; milestone labels must be short, not paragraph cards",
			Rhythm:     "make time or causality visible with one continuous axis",
		}
	case 3:
		return pptHTMLSlidePlan{
			Role:       "evidence board",
			Layout:     "two-column dossier / evidence comparison",
			VisualLead: "layered document panels, source tabs, seals, table fragments, or comparison plaques",
			Density:    "medium density; two to four major panels only",
			Rhythm:     "turn source material into an evidence composition rather than a dashboard",
		}
	case 4:
		return pptHTMLSlidePlan{
			Role:       "matrix",
			Layout:     "ledger / matrix / decision board",
			VisualLead: "a disciplined matrix, rank ladder, responsibility map, or structured table excerpt",
			Density:    "medium to high density, but with clear hierarchy and large readable labels",
			Rhythm:     "use precise alignment and repetition as the visual interest",
		}
	default:
		return pptHTMLSlidePlan{
			Role:       "manifesto",
			Layout:     "quote / manifesto / section divider",
			VisualLead: "one sentence or phrase set as a large editorial statement, with a small evidence strip",
			Density:    "low density; let whitespace carry tension",
			Rhythm:     "give the deck a breathing slide before returning to evidence",
		}
	}
}

func firstNonEmptyString(values ...string) string {
	for _, value := range values {
		if trimmed := strings.TrimSpace(value); trimmed != "" {
			return trimmed
		}
	}
	return ""
}

func fallbackPPTHTMLSlideBrief(slideNumber, totalSlides int) pptHTMLSlideBrief {
	plan := pptHTMLSlidePlanFor(slideNumber, totalSlides)
	title := fmt.Sprintf("슬라이드 %02d 핵심 장면", slideNumber)
	if slideNumber <= 1 {
		title = "덱의 핵심 주제 선언"
	} else if totalSlides > 1 && slideNumber == totalSlides {
		title = "최종 판단과 다음 행동"
	}
	return pptHTMLSlideBrief{
		Number:          slideNumber,
		Role:            plan.Role,
		Title:           title,
		CoreMessage:     "자료 전체에서 이 순서에 맞는 하나의 핵심 메시지만 뽑아 발표 장면으로 만듭니다.",
		SpeakerTakeaway: "발표자가 이 장에서 청중에게 남길 한 문장 판단을 분명히 합니다.",
		Evidence:        []string{"원문 자료의 사실, 수치, 날짜, 고유명사를 우선 사용합니다."},
		SourceAnchors:   []string{"원문 자료에서 확인되는 문구와 숫자만 사용합니다."},
		ContentBudget:   "제목 18~28자, 리드 1문장, 보조 근거 2~3개, 화면 본문 총 220자 이내",
		VisualLead:      plan.VisualLead,
		VisualHierarchy: "큰 주인공 1개, 보조 근거 2~3개, 출처/맥락은 작은 레일로 낮춥니다.",
		LayoutHint:      plan.Layout,
		Transition:      plan.Rhythm,
		Avoid:           "같은 크기 번호 행 목록, 프롬프트 라벨, 내부 제작 메모, 자료에 없는 임의 주장",
	}
}

func (plan pptHTMLDeckPlan) briefFor(slideNumber, totalSlides int) pptHTMLSlideBrief {
	hasNumberedBriefs := false
	for _, brief := range plan.Slides {
		if brief.Number == slideNumber {
			return mergePPTHTMLSlideBrief(brief, fallbackPPTHTMLSlideBrief(slideNumber, totalSlides), slideNumber)
		}
		if brief.Number > 0 {
			hasNumberedBriefs = true
		}
	}
	if hasNumberedBriefs {
		return fallbackPPTHTMLSlideBrief(slideNumber, totalSlides)
	}
	index := slideNumber - 1
	if index >= 0 && index < len(plan.Slides) {
		return mergePPTHTMLSlideBrief(plan.Slides[index], fallbackPPTHTMLSlideBrief(slideNumber, totalSlides), slideNumber)
	}
	return fallbackPPTHTMLSlideBrief(slideNumber, totalSlides)
}

func mergePPTHTMLSlideBrief(primary, fallback pptHTMLSlideBrief, slideNumber int) pptHTMLSlideBrief {
	if primary.Number <= 0 {
		primary.Number = slideNumber
	}
	primary.Role = firstNonEmptyString(primary.Role, fallback.Role)
	primary.Title = firstNonEmptyString(primary.Title, fallback.Title)
	primary.CoreMessage = firstNonEmptyString(primary.CoreMessage, fallback.CoreMessage)
	primary.SpeakerTakeaway = firstNonEmptyString(primary.SpeakerTakeaway, fallback.SpeakerTakeaway)
	if len(primary.Evidence) == 0 {
		primary.Evidence = append([]string(nil), fallback.Evidence...)
	}
	if len(primary.SourceAnchors) == 0 {
		primary.SourceAnchors = append([]string(nil), fallback.SourceAnchors...)
	}
	primary.ContentBudget = firstNonEmptyString(primary.ContentBudget, fallback.ContentBudget)
	primary.VisualLead = firstNonEmptyString(primary.VisualLead, fallback.VisualLead)
	primary.VisualHierarchy = firstNonEmptyString(primary.VisualHierarchy, fallback.VisualHierarchy)
	primary.LayoutHint = firstNonEmptyString(primary.LayoutHint, fallback.LayoutHint)
	primary.Transition = firstNonEmptyString(primary.Transition, fallback.Transition)
	primary.Avoid = firstNonEmptyString(primary.Avoid, fallback.Avoid)
	return primary
}

func pptHTMLDeckPlanBlock(plan pptHTMLDeckPlan, totalSlides int) string {
	var builder strings.Builder
	builder.WriteString("- 덱 제목: ")
	builder.WriteString(firstNonEmptyString(plan.Title, "자료 기반 HTML 슬라이드 덱"))
	builder.WriteString("\n- 청중/상황: ")
	builder.WriteString(firstNonEmptyString(plan.Audience, "자료를 빠르게 판단해야 하는 내부 브리핑 청중"))
	builder.WriteString("\n- 핵심 논지: ")
	builder.WriteString(firstNonEmptyString(plan.Thesis, "자료 전체의 핵심 주장과 근거를 슬라이드별로 분담합니다."))
	builder.WriteString("\n- 서사 흐름: ")
	builder.WriteString(firstNonEmptyString(plan.StoryArc, "문제 제기에서 구조, 근거, 판단, 결론으로 이어지는 흐름"))
	builder.WriteString("\n- 디자인 시스템: ")
	builder.WriteString(firstNonEmptyString(plan.DesignSystem, "선택 템플릿의 DNA를 유지하되 슬라이드마다 시각 주인공을 다르게 둡니다."))
	if digest := bulletBlock(plan.SourceDigest); digest != "" {
		builder.WriteString("\n- 자료 요지:\n")
		builder.WriteString(digest)
	}
	if facts := bulletBlock(plan.KeyFacts); facts != "" {
		builder.WriteString("- 핵심 사실/수치:\n")
		builder.WriteString(facts)
	}
	builder.WriteString("\n- 전체 슬라이드 설계:\n")
	if len(plan.Slides) == 0 {
		for i := 1; i <= totalSlides; i++ {
			brief := fallbackPPTHTMLSlideBrief(i, totalSlides)
			builder.WriteString(fmt.Sprintf("  %02d. %s / %s / %s\n", i, brief.Role, brief.Title, brief.VisualLead))
		}
		return builder.String()
	}
	limit := len(plan.Slides)
	if totalSlides > 0 && limit > totalSlides {
		limit = totalSlides
	}
	for i := 0; i < limit; i++ {
		brief := mergePPTHTMLSlideBrief(plan.Slides[i], fallbackPPTHTMLSlideBrief(i+1, totalSlides), i+1)
		builder.WriteString(fmt.Sprintf("  %02d. %s / %s / %s\n", brief.Number, brief.Role, brief.Title, brief.VisualLead))
	}
	return builder.String()
}

func pptHTMLSlideBriefBlock(brief pptHTMLSlideBrief) string {
	var builder strings.Builder
	builder.WriteString(fmt.Sprintf("- 번호: %02d\n", brief.Number))
	builder.WriteString("- 역할: ")
	builder.WriteString(brief.Role)
	builder.WriteString("\n- 화면 제목 후보: ")
	builder.WriteString(brief.Title)
	builder.WriteString("\n- 핵심 메시지: ")
	builder.WriteString(brief.CoreMessage)
	builder.WriteString("\n- 발표자 takeaway: ")
	builder.WriteString(brief.SpeakerTakeaway)
	builder.WriteString("\n- 근거/소재:\n")
	if evidence := bulletBlock(brief.Evidence); evidence != "" {
		builder.WriteString(evidence)
	} else {
		builder.WriteString("- 원문 자료에서 확인되는 사실만 사용합니다.\n")
	}
	builder.WriteString("- 원문 앵커:\n")
	if anchors := bulletBlock(brief.SourceAnchors); anchors != "" {
		builder.WriteString(anchors)
	} else {
		builder.WriteString("- 자료에서 직접 확인되는 문구와 숫자만 화면에 씁니다.\n")
	}
	builder.WriteString("- 화면 분량 예산: ")
	builder.WriteString(brief.ContentBudget)
	builder.WriteString("\n")
	builder.WriteString("- 시각 주인공: ")
	builder.WriteString(brief.VisualLead)
	builder.WriteString("\n- 시각 위계: ")
	builder.WriteString(brief.VisualHierarchy)
	builder.WriteString("\n- 구도 힌트: ")
	builder.WriteString(brief.LayoutHint)
	builder.WriteString("\n- 앞뒤 흐름: ")
	builder.WriteString(brief.Transition)
	builder.WriteString("\n- 피해야 할 것: ")
	builder.WriteString(brief.Avoid)
	builder.WriteString("\n")
	return builder.String()
}

func buildPPTHTMLDeckPlanPrompt(req TransformationRequest, style pptTemplateStyle, sourceContext string, totalSlides int) string {
	if totalSlides <= 0 {
		totalSlides = 6
	}

	var prompt strings.Builder
	prompt.WriteString("당신은 발표자료 덱을 먼저 설계하는 콘텐츠 디렉터이자 아트디렉터입니다.\n")
	prompt.WriteString("아래 자료 전체를 읽고 HTML 슬라이드 생성 전에 사용할 덱 플랜 JSON을 만드세요. 실제 슬라이드 HTML은 아직 만들지 않습니다.\n\n")
	prompt.WriteString("출력 규칙:\n")
	prompt.WriteString("- JSON 객체 하나만 출력하세요. markdown 코드블록, 설명, 주석은 금지입니다.\n")
	prompt.WriteString("- 모든 텍스트는 한국어 발표자료 문장으로 작성하세요.\n")
	prompt.WriteString(fmt.Sprintf("- slides 배열은 반드시 정확히 %d개여야 하며 number는 1부터 %d까지 빠짐없이 사용하세요.\n", totalSlides, totalSlides))
	prompt.WriteString("- 각 슬라이드는 자료 전체에서 맡을 책임 범위가 달라야 합니다. 같은 구조의 번호 목록을 반복하는 플랜은 실패입니다.\n")
	prompt.WriteString("- 자료에 없는 단정, 허위 수치, 가짜 출처, 내부 제작 메모는 금지입니다.\n")
	prompt.WriteString("- visual_lead와 layout_hint는 실제 HTML/CSS 장면을 만들 수 있을 만큼 구체적으로 쓰세요.\n\n")

	prompt.WriteString("JSON 스키마:\n")
	prompt.WriteString(`{"deck_title":"...","audience":"...","deck_thesis":"...","story_arc":"...","design_system":"...","source_digest":["..."],"key_facts":["..."],"slides":[{"number":1,"role":"cover","title":"...","core_message":"...","speaker_takeaway":"...","evidence":["..."],"source_anchors":["..."],"content_budget":"...","visual_lead":"...","visual_hierarchy":"...","layout_hint":"...","transition":"...","avoid":"..."}]}`)
	prompt.WriteString("\n\n")

	prompt.WriteString("기획 절차:\n")
	prompt.WriteString("1. 자료 감사: source_digest에는 자료의 큰 주제 3~5개를, key_facts에는 화면에 쓸 수 있는 날짜/수치/고유명사/비교 기준 4~8개를 뽑으세요.\n")
	prompt.WriteString("2. 관점 결정: deck_thesis는 단순 요약 제목이 아니라 이 덱이 청중에게 설득하려는 판단이어야 합니다.\n")
	prompt.WriteString("3. 편집 배분: 각 슬라이드는 전체 자료의 일부만 맡습니다. 같은 사실을 여러 장에 반복하지 말고, 장마다 질문과 답이 달라야 합니다.\n")
	prompt.WriteString("4. 화면 예산: content_budget에 제목 길이, 리드 문장 수, 보조 근거 수, 총 화면 텍스트 상한을 구체적으로 적으세요.\n")
	prompt.WriteString("5. 검증: source_anchors는 원문에서 직접 확인되는 짧은 문구/숫자만 넣고, 불확실하면 쓰지 마세요.\n\n")

	prompt.WriteString("덱 플랜 작성 기준:\n")
	prompt.WriteString("- 1장은 표지처럼 덱 전체의 판단을 선언하고, 마지막 장은 generic thank-you가 아니라 결론/다음 행동으로 끝내세요.\n")
	prompt.WriteString("- 중간 장은 구조도, 대형 수치/키워드, 타임라인, 증빙 보드, 비교 매트릭스, 선언 장면을 의도적으로 섞으세요.\n")
	prompt.WriteString("- 각 장의 title은 18~32자 안팎의 발표용 제목으로 줄이세요. 긴 문장형 제목을 그대로 쓰면 HTML에서 잘립니다.\n")
	prompt.WriteString("- 각 장의 core_message는 1문장으로 제한하고, evidence는 2~3개만 넣으세요. 4개가 필요하면 한 개는 작은 출처 레일로 낮추세요.\n")
	prompt.WriteString("- 제목과 core_message는 서로 중복하지 말고, title은 화면에서 보이는 말, core_message는 기획 의도, speaker_takeaway는 발표자가 말할 결론으로 구분하세요.\n")
	prompt.WriteString("- layout_hint에는 '왼쪽 제목+오른쪽 카드' 같은 안전틀 대신 지도/문서/축/매트릭스/대형 타이포 등 장면 구조를 명시하세요.\n\n")

	prompt.WriteString("내용 선별 금지/필수:\n")
	prompt.WriteString("- 금지: 자료 문단을 그대로 길게 옮기기, 5개 이상 bullet, 모든 수치를 한 장에 몰아넣기, 비교 근거 없이 vs 구조 만들기.\n")
	prompt.WriteString("- 금지: %d, %s, %!d(BADINDEX), BADINDEX 같은 포맷 문자열이나 템플릿 내부 표기.\n")
	prompt.WriteString("- 필수: 슬라이드마다 '무엇을 보여줄지'보다 '청중이 무엇을 판단해야 하는지'를 먼저 정하세요.\n")
	prompt.WriteString("- 필수: 화면 텍스트는 짧은 발표문으로 쓰고, 설명은 speaker_takeaway와 source_anchors로 넘기세요.\n\n")

	prompt.WriteString("선택 템플릿:\n")
	prompt.WriteString("- 이름: ")
	prompt.WriteString(style.Name)
	prompt.WriteString("\n- 미학: ")
	prompt.WriteString(style.Aesthetic)
	prompt.WriteString("\n- 배경: ")
	prompt.WriteString(style.Background)
	prompt.WriteString("\n")
	prompt.WriteString(pptTemplateContractBlock(req.Style))
	prompt.WriteString("\n")
	prompt.WriteString(pptDeckDesignReferencePrompt())
	prompt.WriteString("\n\n")
	prompt.WriteString(pptPresentationComponentLibraryPrompt())
	prompt.WriteString("\n\n")
	prompt.WriteString(pptPresentationElementLibraryPrompt())
	prompt.WriteString("\n\n")

	if guide := strings.TrimSpace(req.Prompt); guide != "" {
		prompt.WriteString("사용자 추가 지시:\n")
		prompt.WriteString(guide)
		prompt.WriteString("\n\n")
	}

	prompt.WriteString("자료:\n")
	prompt.WriteString(sourceContext)

	return prompt.String()
}

func buildPPTHTMLSlidePrompt(req TransformationRequest, style pptTemplateStyle, sourceContext, previousContext string, slideNumber, totalSlides int, deckPlan pptHTMLDeckPlan) string {
	brief := deckPlan.briefFor(slideNumber, totalSlides)
	fallbackPlan := pptHTMLSlidePlanFor(slideNumber, totalSlides)
	plan := pptHTMLSlidePlan{
		Role:       firstNonEmptyString(brief.Role, fallbackPlan.Role),
		Layout:     firstNonEmptyString(brief.LayoutHint, fallbackPlan.Layout),
		VisualLead: firstNonEmptyString(brief.VisualLead, fallbackPlan.VisualLead),
		Density:    fallbackPlan.Density,
		Rhythm:     firstNonEmptyString(brief.Transition, fallbackPlan.Rhythm),
	}
	paletteBlock := ""
	for _, item := range style.Palette {
		paletteBlock += "- " + item + "\n"
	}
	elementBlock := ""
	for _, item := range style.Elements {
		elementBlock += "- " + item + "\n"
	}
	avoidBlock := ""
	for _, item := range style.Avoid {
		avoidBlock += "- " + item + "\n"
	}

	var prompt strings.Builder
	prompt.WriteString("당신은 Claude Design/Genspark처럼 주제에 맞는 HTML/CSS 슬라이드를 직접 설계하는 시니어 발표자료 디자이너입니다.\n")
	prompt.WriteString("아래 자료를 바탕으로 전체 덱 중 한 장만 완성하세요. 기존 템플릿에 끼워 넣지 말고, 이 장의 내용에 맞는 장면과 CSS를 새로 설계하세요.\n")
	prompt.WriteString("이 지침은 고급 HTML 슬라이드 레퍼런스의 핵심 규칙을 한국어로 옮긴 것입니다. 제작자, 도구, reference 같은 메타 이름은 화면에 절대 노출하지 마세요.\n\n")

	prompt.WriteString("출력 규칙:\n")
	prompt.WriteString("- 코드블록, 설명, markdown 없이 <style>...</style>와 <section class=\"slide slide-")
	prompt.WriteString(fmt.Sprintf("%02d", slideNumber))
	prompt.WriteString(" ...\">...</section>만 출력하세요.\n")
	prompt.WriteString("- script, 외부 CDN, 외부 이미지, 외부 폰트는 금지입니다. 오프라인 내부망에서 그대로 열려야 합니다.\n")
	prompt.WriteString("- 이 슬라이드는 독립 iframe에서 렌더링됩니다. 필요한 CSS 변수, 기본 타이포그래피, 배경, 장식 규칙은 이 장의 <style>에 모두 포함하세요.\n")
	prompt.WriteString("- CSS 선택자는 .slide-")
	prompt.WriteString(fmt.Sprintf("%02d", slideNumber))
	prompt.WriteString(" 접두를 중심으로 작성해 다른 장과 충돌하지 않게 하세요.\n")
	prompt.WriteString("- 모든 화면 텍스트는 한국어여야 합니다. 내부 라벨, 제작 메모, 레이아웃명, 디자인 철학명은 화면에 쓰지 마세요.\n")
	prompt.WriteString("- 한 장은 16:9입니다. 제목/근거/시각 은유를 실제 HTML 구조와 CSS로 완성하세요.\n")
	prompt.WriteString("- 고정 캔버스 규칙: 기준 크기는 1600px x 900px입니다. .slide-")
	prompt.WriteString(fmt.Sprintf("%02d", slideNumber))
	prompt.WriteString("는 width:1600px; height:900px; position:relative; overflow:hidden으로 설계하세요. 렌더러가 전체 캔버스를 축소/확대하므로 vw/vh, 100vh, 100vw, clamp(), 화면폭 기반 media query에 기대지 마세요.\n")
	prompt.WriteString("- 레이아웃 안정성: 주요 위치, 그리드, 타이포그래피는 px 단위로 고정하세요. 퍼센트는 큰 영역 분할에만 쓰고, 핵심 텍스트 박스 폭은 반드시 고정하거나 min-width를 확보하세요.\n")
	prompt.WriteString("- 안전 영역: 바깥 72px은 비워두고, 모든 텍스트/도형은 1600x900 안에 완전히 들어와야 합니다. 한국어 본문 열은 최소 220px 이상, 제목은 최대 2줄, 카드 본문은 1~3줄로 제한하세요.\n")
	prompt.WriteString("- 실제 텍스트가 들어간 요소는 grid/flex 흐름 안에 배치하세요. 제목, 본문, 카드, 다이어그램 라벨에는 position:absolute/fixed, 음수 top/left/right/bottom, translate로 화면 밖으로 미는 처리, 회전 배치를 쓰지 마세요.\n")
	prompt.WriteString("- CSS에는 !important와 inline style을 쓰지 마세요. 본문에는 text-align:justify, 임의 word-spacing, 음수 letter-spacing을 쓰지 말고 왼쪽 정렬과 자연 줄바꿈으로 처리하세요.\n")
	prompt.WriteString("- 배경용 초대형 영문 타이포, 장식 도장, 사선 텍스트가 내용을 덮지 않게 하세요. 화면에 보이는 라벨과 제목은 한국어 중심이어야 합니다.\n")
	prompt.WriteString("- 텍스트는 반드시 최종 슬라이드 문장처럼 보이게 쓰세요. '대제목:', '포인트 1:', '레이아웃:' 같은 프롬프트 파편은 금지입니다.\n\n")
	prompt.WriteString(pptHTMLQualityGatePrompt())
	prompt.WriteString("\n\n")
	prompt.WriteString(pptDeckDesignReferencePrompt())
	prompt.WriteString("\n\n")
	prompt.WriteString(pptPresentationComponentLibraryPrompt())
	prompt.WriteString("\n\n")
	prompt.WriteString(pptPresentationElementLibraryPrompt())
	prompt.WriteString("\n\n")

	prompt.WriteString("슬라이드 제작 순서와 장면 역할:\n")
	prompt.WriteString(fmt.Sprintf("- 순서: %d/%d\n", slideNumber, totalSlides))
	prompt.WriteString("- 역할: ")
	prompt.WriteString(plan.Role)
	prompt.WriteString("\n- 권장 구도: ")
	prompt.WriteString(plan.Layout)
	prompt.WriteString("\n- 이 장의 시각 주인공: ")
	prompt.WriteString(plan.VisualLead)
	prompt.WriteString("\n- 정보 밀도: ")
	prompt.WriteString(plan.Density)
	prompt.WriteString("\n- 덱 리듬: ")
	prompt.WriteString(plan.Rhythm)
	prompt.WriteString("\n\n")

	prompt.WriteString("전체 덱 플랜(자료 전체를 정리한 설계도):\n")
	prompt.WriteString(pptHTMLDeckPlanBlock(deckPlan, totalSlides))
	prompt.WriteString("\n이 슬라이드 brief(반드시 이 책임 범위만 구현):\n")
	prompt.WriteString(pptHTMLSlideBriefBlock(brief))
	prompt.WriteString("- 중요: 자료 전체를 다시 균등 요약하지 말고, 위 brief의 핵심 메시지와 근거만 시각화하세요.\n")
	prompt.WriteString("- 중요: 이전/다음 슬라이드가 맡은 주제를 침범하지 말고 이 장의 역할을 완성하세요.\n\n")

	prompt.WriteString("화면 카피 작성 규칙:\n")
	prompt.WriteString("- title은 brief.title을 그대로 복사해도 길면 18~28자 안쪽으로 다시 압축하세요. 긴 명사구는 2줄 이하가 되도록 핵심 단어만 남깁니다.\n")
	prompt.WriteString("- h1에는 title 또는 그보다 더 짧은 문구만 넣고, core_message는 lead 한 문장으로 분리하세요.\n")
	prompt.WriteString("- evidence는 2~3개만 화면에 큰 글자로 쓰세요. source_anchors는 작은 출처/근거 레일에만 씁니다.\n")
	prompt.WriteString("- 한 장의 보이는 한국어 텍스트 총량은 220자 이내를 목표로 하세요. 넘치면 근거를 합치거나 다음 장으로 넘기세요.\n")
	prompt.WriteString("- 포맷 문자열, 내부 변수명, BADINDEX, 영어 레퍼런스 라벨은 화면에 절대 쓰지 마세요.\n\n")

	prompt.WriteString("고급 HTML 슬라이드 제작 규칙:\n")
	prompt.WriteString("- HTML이 원본 산출물입니다. PDF/PPTX는 나중의 파생물이라고 가정하고, 브라우저에서 보이는 완성도를 최우선으로 하세요.\n")
	prompt.WriteString("- 한 장은 독립 HTML 파일처럼 생각하세요. 다른 장의 CSS나 공통 컴포넌트에 기대지 말고, 이 장만 열어도 완성작이어야 합니다.\n")
	prompt.WriteString("- 이 슬라이드는 안전 텍스트틀이 아니라 디자인 산출물입니다. 제목과 bullet을 정해진 행 목록에 꽂는 방식은 실패입니다.\n")
	prompt.WriteString("- 먼저 디자인 시스템을 상상하세요: 배경은 최대 2종, 제목/본문 폰트 역할은 2종 이하, 색상은 주색/보조색/강조색/중립색으로 제한합니다.\n")
	prompt.WriteString("- 덱에는 intentional variety가 필요합니다. 같은 크기 카드 반복, 같은 박스 구조 반복, 같은 제목 위치 반복은 피하세요.\n")
	prompt.WriteString("- 각 장의 시각 주인공 유형을 바꾸세요: 표지는 큰 타이포, 구조 장은 지도/관계도, 근거 장은 문서 보드, 수치 장은 대형 숫자, 시간 장은 축, 결론 장은 큰 문장.\n")
	prompt.WriteString("- PPT 스케일을 지키세요: 제목은 60~120px 체감, 히어로 문자는 140px 이상 가능, 본문은 24px 미만처럼 보이면 실패입니다.\n")
	prompt.WriteString("- 한 장에 1개 핵심 주장만 둡니다. 보조점은 2~4개가 상한입니다. 많으면 작은 배경 hint로 낮추고 주인공을 유지하세요.\n")
	prompt.WriteString("- Mood, not layout: 위치를 기계적으로 채우지 말고, 자료가 풍기는 감정과 도메인을 시각 언어로 번역하세요.\n")
	prompt.WriteString("- 디자인 검수 기준: 철학 일관성, 시각 위계, 정렬/간격 디테일, 기능성, 독창성을 모두 통과해야 합니다.\n\n")

	prompt.WriteString("디자인 철학 후보를 내부적으로 고르세요. 이름은 화면에 쓰지 말고 구체 특성만 실행하세요:\n")
	prompt.WriteString("- Typographic Identity: 흑백과 1개 포인트 색, 거대한 글자, 60% 이상 여백, 글자가 곧 이미지입니다.\n")
	prompt.WriteString("- Scientific Data: 과학 저널처럼 차분하고 정밀한 데이터, 각주, 축, 주석선, 출처 라벨이 중심입니다.\n")
	prompt.WriteString("- Swiss Modern: 8pt 그리드, 엄격한 정렬, 제한된 색, 큰 숫자와 선형 질서로 힘을 만듭니다.\n")
	prompt.WriteString("- System Design: 리서치 보드, 시스템 맵, 모듈, 연결선으로 복잡한 관계를 조용하게 설명합니다.\n")
	prompt.WriteString("- Quiet Minimal: 넓은 여백, 종이감, 낮은 대비, 작은 캡션과 한 문장으로 신뢰를 만듭니다.\n")
	prompt.WriteString("- Book Architecture: 책의 지면처럼 경계, 페이지감, 비대칭 여백, 예기치 않은 색 조합으로 정보를 물성화합니다.\n")
	prompt.WriteString("- Cartographic Data: 지도처럼 레이어, 경로, 밀도, 등고선, 좌표 라벨로 관계를 보여줍니다.\n")
	prompt.WriteString("- Conceptual Minimal: 하나의 아이디어를 하나의 형식으로 밀어붙이고, 문자와 기하만으로 강하게 말합니다.\n\n")

	prompt.WriteString("선택된 출발 스타일은 참고 재료입니다. 그대로 복사하지 말고 자료에 맞게 재설계하세요:\n")
	prompt.WriteString("- 이름: ")
	prompt.WriteString(style.Name)
	prompt.WriteString("\n- 벤치마크: ")
	prompt.WriteString(style.Benchmark)
	prompt.WriteString("\n- 미학: ")
	prompt.WriteString(style.Aesthetic)
	prompt.WriteString("\n- 배경: ")
	prompt.WriteString(style.Background)
	prompt.WriteString("\n- 제목 폰트 방향: ")
	prompt.WriteString(style.HeadingFont)
	prompt.WriteString("\n- 본문 폰트 방향: ")
	prompt.WriteString(style.BodyFont)
	prompt.WriteString("\n- 팔레트:\n")
	prompt.WriteString(paletteBlock)
	prompt.WriteString("- 시각 요소:\n")
	prompt.WriteString(elementBlock)
	prompt.WriteString("- 피해야 할 것:\n")
	prompt.WriteString(avoidBlock)
	prompt.WriteString("\n선택 템플릿 생성 계약:\n")
	prompt.WriteString(pptTemplateContractBlock(req.Style))
	prompt.WriteString("이 계약은 색상 참고보다 우선합니다. 각 슬라이드의 HTML 구조, CSS 그리드, 텍스트 위계, 시각 주인공이 이 계약을 드러내야 합니다.\n\n")

	if guide := strings.TrimSpace(req.Prompt); guide != "" {
		prompt.WriteString("사용자 추가 지시:\n")
		prompt.WriteString(guide)
		prompt.WriteString("\n\n")
	}

	if previousContext != "" {
		prompt.WriteString("이미 생성된 이전 슬라이드 HTML 일부입니다. 디자인 DNA는 이어가되 구도와 시각 주인공은 반복하지 마세요:\n")
		prompt.WriteString(previousContext)
		prompt.WriteString("\n\n")
	}

	prompt.WriteString("주제별 아트 디렉션:\n")
	prompt.WriteString("- 군사/정책/역사/지휘체계 자료라면 프리미엄 전략 브리핑 보드처럼 처리하세요. 깊은 네이비/올리브/차콜/브라스, 계급·문서·지도·연혁·권한 구조의 상징을 쓰되 인물 사진과 가짜 로고는 피하세요.\n")
	prompt.WriteString("- 법무/감사/계약/증빙 자료라면 에디토리얼 증거 보드처럼 처리하세요. 문서 스택, 페이지 탭, 주석선, 표 조각, 도장, 비교 패널을 사용하세요.\n")
	prompt.WriteString("- 데이터/연구 자료라면 차트가 장식이 아니라 주인공이어야 합니다. 축, 범례, 수치, 주석이 실제 의미를 가져야 합니다.\n")
	prompt.WriteString("- 추상 개념/전략 자료라면 큰 문장, 비대칭 그리드, 하나의 은유적 도형으로 밀어붙이세요.\n\n")

	prompt.WriteString("공통 디자인 원칙:\n")
	prompt.WriteString(designContextContractPrompt())
	prompt.WriteString("\n")
	prompt.WriteString(antiAISlopBlacklistPrompt())
	prompt.WriteString("\n")
	prompt.WriteString(scaleAndLegibilityPrompt())
	prompt.WriteString("\n")
	prompt.WriteString(designCritiqueRubricPrompt())
	prompt.WriteString("\n\n")

	prompt.WriteString("자료:\n")
	prompt.WriteString(sourceContext)

	return prompt.String()
}

func buildPPTHTMLRevisionPrompt(req TransformationRequest, style pptTemplateStyle, sourceContext, previousContext string, slideNumber, totalSlides int, currentSnippet string, review pptHTMLDesignReview, deckPlan pptHTMLDeckPlan) string {
	brief := deckPlan.briefFor(slideNumber, totalSlides)
	fallbackPlan := pptHTMLSlidePlanFor(slideNumber, totalSlides)
	plan := pptHTMLSlidePlan{
		Role:       firstNonEmptyString(brief.Role, fallbackPlan.Role),
		Layout:     firstNonEmptyString(brief.LayoutHint, fallbackPlan.Layout),
		VisualLead: firstNonEmptyString(brief.VisualLead, fallbackPlan.VisualLead),
		Density:    fallbackPlan.Density,
		Rhythm:     firstNonEmptyString(brief.Transition, fallbackPlan.Rhythm),
	}
	paletteBlock := ""
	for _, item := range style.Palette {
		paletteBlock += "- " + item + "\n"
	}
	elementBlock := ""
	for _, item := range style.Elements {
		elementBlock += "- " + item + "\n"
	}
	avoidBlock := ""
	for _, item := range style.Avoid {
		avoidBlock += "- " + item + "\n"
	}

	var prompt strings.Builder
	prompt.WriteString("당신은 HTML 슬라이드 초안을 비판적으로 다시 설계하는 시니어 발표자료 아트디렉터입니다.\n")
	prompt.WriteString("아래 초안은 자동 디자인 리뷰에서 실패했습니다. 텍스트를 정해진 구조에 다시 끼우지 말고, 같은 사실을 더 완성도 높은 HTML 슬라이드 장면으로 재작성하세요.\n\n")

	prompt.WriteString("출력 규칙:\n")
	prompt.WriteString("- 코드블록, 설명, markdown 없이 <style>...</style>와 <section class=\"slide slide-")
	prompt.WriteString(fmt.Sprintf("%02d", slideNumber))
	prompt.WriteString(" ...\">...</section>만 출력하세요.\n")
	prompt.WriteString("- script, 외부 CDN, 외부 이미지, 외부 폰트는 금지입니다. 오프라인 내부망에서 그대로 열려야 합니다.\n")
	prompt.WriteString("- .slide-")
	prompt.WriteString(fmt.Sprintf("%02d", slideNumber))
	prompt.WriteString("는 width:1600px; height:900px; position:relative; overflow:hidden으로 설계하세요.\n")
	prompt.WriteString("- 모든 화면 텍스트는 한국어 발표 문장이어야 합니다. 대제목:, 포인트 1:, 레이아웃:, placeholder 같은 제작 파편을 화면에 쓰지 마세요.\n")
	prompt.WriteString("- %d, %s, %!d(BADINDEX), %!s(MISSING), BADINDEX 같은 포맷 문자열은 절대 출력하지 말고, 페이지 표기는 ")
	prompt.WriteString(fmt.Sprintf("%02d", slideNumber))
	prompt.WriteString("처럼 실제 숫자로 쓰세요.\n\n")

	prompt.WriteString(pptHTMLQualityGatePrompt())
	prompt.WriteString("\n\n")
	prompt.WriteString(pptDeckDesignReferencePrompt())
	prompt.WriteString("\n\n")
	prompt.WriteString(pptPresentationComponentLibraryPrompt())
	prompt.WriteString("\n\n")
	prompt.WriteString(pptPresentationElementLibraryPrompt())
	prompt.WriteString("\n\n")

	prompt.WriteString("사후 디자인 리뷰 결과:\n")
	prompt.WriteString(fmt.Sprintf("- 점수: %d/100\n", review.Score))
	prompt.WriteString(review.issueBlock())
	prompt.WriteString("\n재작성 목표:\n")
	prompt.WriteString("- 초안의 사실과 핵심 문장은 보존하되 HTML 구조와 CSS 구도는 새로 짜세요.\n")
	prompt.WriteString("- 텍스트를 안전한 고정 목록 구조에 끼워 넣지 마세요. 한 장의 시각 주인공을 먼저 정하고, 나머지 정보는 보조 레일이나 근거 조각으로 낮추세요.\n")
	prompt.WriteString("- 같은 크기 카드/행/번호 목록이 반복된 초안이면 반드시 다른 장면 구조로 바꾸세요: 지도/관계도, 문서 보드, 대형 숫자, 타임라인, 매트릭스, 큰 인용/선언 중 하나를 선택하세요.\n")
	prompt.WriteString("- 정렬, 여백, 텍스트 크기 대비가 보이도록 큰 요소와 작은 요소의 역할 차이를 분명히 만드세요.\n\n")

	prompt.WriteString("슬라이드 역할:\n")
	prompt.WriteString(fmt.Sprintf("- 순서: %d/%d\n", slideNumber, totalSlides))
	prompt.WriteString("- 역할: ")
	prompt.WriteString(plan.Role)
	prompt.WriteString("\n- 권장 구도: ")
	prompt.WriteString(plan.Layout)
	prompt.WriteString("\n- 시각 주인공: ")
	prompt.WriteString(plan.VisualLead)
	prompt.WriteString("\n- 정보 밀도: ")
	prompt.WriteString(plan.Density)
	prompt.WriteString("\n- 덱 리듬: ")
	prompt.WriteString(plan.Rhythm)
	prompt.WriteString("\n\n")

	prompt.WriteString("전체 덱 플랜:\n")
	prompt.WriteString(pptHTMLDeckPlanBlock(deckPlan, totalSlides))
	prompt.WriteString("\n이 슬라이드 brief:\n")
	prompt.WriteString(pptHTMLSlideBriefBlock(brief))
	prompt.WriteString("재작성할 때도 이 brief의 메시지/근거/시각 주인공을 우선하세요.\n\n")
	prompt.WriteString("재작성 카피 규칙:\n")
	prompt.WriteString("- 긴 제목은 18~28자 안쪽으로 다시 편집하고, h1은 최대 2줄에 들어가게 하세요.\n")
	prompt.WriteString("- 화면에 보이는 근거는 2~3개만 남기고 나머지는 작은 출처 레일 또는 삭제로 처리하세요.\n")
	prompt.WriteString("- BADINDEX, %!d, %!s, %d, %s 같은 포맷 문자열은 발견 즉시 실제 숫자 또는 빈 문자열로 바꾸세요.\n")
	prompt.WriteString("- 초안의 CSS 구조를 보존하려 하지 말고, 텍스트가 잘렸다면 그 장면 구조 자체를 다시 설계하세요.\n\n")

	prompt.WriteString("선택 템플릿 생성 계약:\n")
	prompt.WriteString("- 이름: ")
	prompt.WriteString(style.Name)
	prompt.WriteString("\n- 벤치마크: ")
	prompt.WriteString(style.Benchmark)
	prompt.WriteString("\n- 미학: ")
	prompt.WriteString(style.Aesthetic)
	prompt.WriteString("\n- 배경: ")
	prompt.WriteString(style.Background)
	prompt.WriteString("\n- 제목 폰트 방향: ")
	prompt.WriteString(style.HeadingFont)
	prompt.WriteString("\n- 본문 폰트 방향: ")
	prompt.WriteString(style.BodyFont)
	prompt.WriteString("\n- 팔레트:\n")
	prompt.WriteString(paletteBlock)
	prompt.WriteString("- 시각 요소:\n")
	prompt.WriteString(elementBlock)
	prompt.WriteString("- 피해야 할 것:\n")
	prompt.WriteString(avoidBlock)
	prompt.WriteString(pptTemplateContractBlock(req.Style))
	prompt.WriteString("\n\n")

	if guide := strings.TrimSpace(req.Prompt); guide != "" {
		prompt.WriteString("사용자 추가 지시:\n")
		prompt.WriteString(guide)
		prompt.WriteString("\n\n")
	}

	if previousContext != "" {
		prompt.WriteString("이전 슬라이드 HTML 일부입니다. DNA는 이어가되 구도는 반복하지 마세요:\n")
		prompt.WriteString(previousContext)
		prompt.WriteString("\n\n")
	}

	prompt.WriteString("실패한 초안 HTML입니다. 문장과 사실만 참고하고 구조는 다시 설계하세요:\n")
	prompt.WriteString(truncateForPrompt(currentSnippet, 6000))
	prompt.WriteString("\n\n자료:\n")
	prompt.WriteString(sourceContext)

	return prompt.String()
}

func buildPPTHTMLVisualCritiquePrompt(req TransformationRequest, style pptTemplateStyle, currentSnippet string, review pptHTMLDesignReview, slideNumber, totalSlides int, deckPlan pptHTMLDeckPlan) string {
	brief := deckPlan.briefFor(slideNumber, totalSlides)
	fallbackPlan := pptHTMLSlidePlanFor(slideNumber, totalSlides)
	plan := pptHTMLSlidePlan{
		Role:       firstNonEmptyString(brief.Role, fallbackPlan.Role),
		Layout:     firstNonEmptyString(brief.LayoutHint, fallbackPlan.Layout),
		VisualLead: firstNonEmptyString(brief.VisualLead, fallbackPlan.VisualLead),
		Density:    fallbackPlan.Density,
		Rhythm:     firstNonEmptyString(brief.Transition, fallbackPlan.Rhythm),
	}
	var prompt strings.Builder
	prompt.WriteString("당신은 화면 캡처를 보고 HTML 발표 슬라이드의 디자인 결함을 진단하는 VLM 리뷰어입니다.\n")
	prompt.WriteString("첨부된 이미지는 사용자가 실제 브라우저에서 본 한 장의 슬라이드 캡처입니다. 코드가 아니라 화면을 기준으로 판단하세요.\n\n")
	prompt.WriteString("리뷰 목표:\n")
	prompt.WriteString("- 텍스트 잘림, 겹침, 캔버스 밖 이탈, 너무 작은 글자, 비정상 포맷 문자열, 빈 영역, 목록형 안전틀, 템플릿 DNA 불일치를 찾아내세요.\n")
	prompt.WriteString("- 최종 출력은 한국어 JSON 하나만 반환하세요. markdown 코드블록은 금지입니다.\n")
	prompt.WriteString("- JSON 스키마: {\"severity\":\"low|medium|high\",\"issues\":[\"...\"],\"fix_direction\":\"...\"}\n")
	prompt.WriteString("- 추측하지 말고 화면에서 보이는 문제와 HTML 구조상 의심되는 원인만 짧게 쓰세요.\n\n")
	prompt.WriteString("슬라이드 정보:\n")
	prompt.WriteString(fmt.Sprintf("- 순서: %d/%d\n", slideNumber, totalSlides))
	prompt.WriteString("- 역할: ")
	prompt.WriteString(plan.Role)
	prompt.WriteString("\n- 기대 구도: ")
	prompt.WriteString(plan.Layout)
	prompt.WriteString("\n- 기대 시각 주인공: ")
	prompt.WriteString(plan.VisualLead)
	prompt.WriteString("\n\n")
	prompt.WriteString("이 슬라이드 brief:\n")
	prompt.WriteString(pptHTMLSlideBriefBlock(brief))
	prompt.WriteString("\n")
	prompt.WriteString("선택 템플릿:\n")
	prompt.WriteString("- 이름: ")
	prompt.WriteString(style.Name)
	prompt.WriteString("\n- 미학: ")
	prompt.WriteString(style.Aesthetic)
	prompt.WriteString("\n")
	prompt.WriteString(pptTemplateContractBlock(req.Style))
	prompt.WriteString("\n")
	prompt.WriteString(pptPresentationComponentLibraryPrompt())
	prompt.WriteString("\n")
	prompt.WriteString(pptPresentationElementLibraryPrompt())
	prompt.WriteString("\n")
	if len(review.Issues) > 0 {
		prompt.WriteString("HTML 정적 리뷰에서 이미 감지한 문제:\n")
		prompt.WriteString(review.issueBlock())
		prompt.WriteString("\n")
	}
	prompt.WriteString("현재 슬라이드 HTML 일부:\n")
	prompt.WriteString(truncateForPrompt(currentSnippet, 3500))
	return prompt.String()
}

func infographSceneGrammarPrompt() string {
	return mustPromptFile("infograph_scene_grammar.md")
}

type pptTemplateStyle struct {
	Name        string
	Benchmark   string
	Aesthetic   string
	Background  string
	HeadingFont string
	BodyFont    string
	Palette     []string
	Elements    []string
	Avoid       []string
}

type pptTemplateContract struct {
	DNA          string
	LayoutSystem string
	SlideRhythm  []string
	Required     []string
	Avoid        []string
}

func bulletBlock(items []string) string {
	var builder strings.Builder
	for _, item := range items {
		item = strings.TrimSpace(item)
		if item == "" {
			continue
		}
		builder.WriteString("- ")
		builder.WriteString(item)
		builder.WriteString("\n")
	}
	return builder.String()
}

func getPPTTemplateContract(styleID string) pptTemplateContract {
	switch strings.TrimSpace(styleID) {
	case "basic-dark":
		return pptTemplateContract{
			DNA:          "어두운 연구 보드형 덱. 네이비 배경, 고대비 텍스트, 블루/앰버 신호로 야간 상황판처럼 읽힌다.",
			LayoutSystem: "딥 네이비 캔버스 위에 상태 레일, 소스 칩, 얕은 문서 레이어를 배치한다.",
			SlideRhythm:  []string{"cover=어두운 대형 헤드라인", "status=상태 신호판", "evidence=소스 칩 보드", "close=액션 카드"},
			Required:     []string{"고대비 헤드라인", "블루/앰버 상태 포인트", "소스 칩", "어두운 문서 레이어"},
			Avoid:        []string{"멀티컬러 팔레트", "과한 글로우", "복잡한 앱 UI 패널"},
		}
	case "forensic-board":
		return pptTemplateContract{
			DNA:          "감사, 계약, 청구 자료를 증빙 보드처럼 펼치는 문서형 덱. 근거 흐름이 시각 구조의 주인공이다.",
			LayoutSystem: "문서 썸네일, 페이지 탭, 연결선, 표 조각, 위험 칩을 벽면 보드처럼 정렬한다.",
			SlideRhythm:  []string{"cover=문서 스택", "evidence=증빙 카드", "flow=연결선", "compare=좌우 문서 비교"},
			Required:     []string{"문서 썸네일", "증빙 칩", "표 조각", "연결선"},
			Avoid:        []string{"인물 사진", "스톡 이미지", "장식용 3D 아이콘"},
		}
	case "pentagram-grid":
		return pptTemplateContract{
			DNA:          "문장과 그리드가 주인공인 타이포그래피 덱. 흑백과 한 가지 포인트 색으로 메시지를 밀어붙인다.",
			LayoutSystem: "넓은 여백, 큰 제목, 엄격한 칼럼, 짧은 라벨과 선만 사용한다.",
			SlideRhythm:  []string{"cover=거대한 문장", "fact=대형 숫자", "compare=검은 선형 축", "close=한 문장 선언"},
			Required:     []string{"거대한 제목", "엄격한 그리드", "단일 포인트 색", "짧은 라벨"},
			Avoid:        []string{"사진 콜라주", "장식 일러스트", "촘촘한 카드 그리드"},
		}
	case "fathom-data":
		return pptTemplateContract{
			DNA:          "과학 저널처럼 차분한 데이터 내러티브. 차트, 축, 각주, 출처가 장식이 아니라 판단 도구다.",
			LayoutSystem: "축이 분명한 차트 영역, 데이터 표 조각, 주석선, 출처 레일로 구성한다.",
			SlideRhythm:  []string{"cover=분석 질문", "fact=대형 수치", "matrix=표와 차트", "close=해석 요약"},
			Required:     []string{"축 라벨", "주석선", "출처 각주", "데이터 표 조각"},
			Avoid:        []string{"근거 없는 숫자", "감성적 배경 이미지", "네온 그래프"},
		}
	case "muller-swiss":
		return pptTemplateContract{
			DNA:          "스위스 모더니즘 기반의 정렬형 덱. 반복, 비례, 선형 축, 큰 숫자로 질서를 만든다.",
			LayoutSystem: "12열 그리드, 강한 기준선, 큰 숫자와 직선 분할을 유지한다.",
			SlideRhythm:  []string{"cover=포스터형 제목", "fact=큰 숫자", "timeline=단일 축", "matrix=정렬 표"},
			Required:     []string{"12열 그리드", "큰 숫자", "직선 기준선", "제한된 색상"},
			Avoid:        []string{"비정렬 플로팅 요소", "둥근 말풍선", "부드러운 파스텔 그라데이션"},
		}
	case "takram-system":
		return pptTemplateContract{
			DNA:          "제품 리서치와 시스템 구조를 차분한 모듈과 연결선으로 설명하는 전략형 덱.",
			LayoutSystem: "모듈 카드, 시스템 맵, 흐름선, 낮은 대비 패널로 원인-구조-결과를 연결한다.",
			SlideRhythm:  []string{"cover=시스템 질문", "flow=모듈 맵", "evidence=리서치 보드", "compare=프로세스 분기"},
			Required:     []string{"모듈", "흐름선", "시스템 맵", "계층형 라벨"},
			Avoid:        []string{"마케팅 히어로", "정체 없는 추상 장식", "과한 미래감"},
		}
	case "quiet-minimal":
		return pptTemplateContract{
			DNA:          "넓은 여백과 낮은 대비로 한 장에 하나의 결론만 남기는 조용한 프리미엄 덱.",
			LayoutSystem: "큰 빈 여백, 작은 캡션, 얇은 선, 1개 핵심 문장과 1~2개 근거만 둔다.",
			SlideRhythm:  []string{"cover=한 문장", "fact=작은 근거", "section=비움", "close=결론 문장"},
			Required:     []string{"넓은 여백", "작은 캡션", "얇은 선", "낮은 정보 밀도"},
			Avoid:        []string{"빽빽한 대시보드", "강한 네온", "무거운 그림자"},
		}
	case "slidev-editorial":
		return pptTemplateContract{
			DNA:          "Slidev식 cover, section, two-cols 리듬을 가진 편집형 스토리 덱.",
			LayoutSystem: "큰 세리프 제목, 넓은 여백, 두 개 안팎의 주 패널, 섹션 전환 리듬을 유지한다.",
			SlideRhythm:  []string{"cover=포스터형 표지", "section=장면 전환", "two-cols=본문", "close=엔딩 포스터"},
			Required:     []string{"큰 세리프 제목", "섹션 리듬", "두 열 본문", "문서/차트 중심 패널"},
			Avoid:        []string{"작은 카드 다량 반복", "유리질 반투명 패널", "과한 블러"},
		}
	case "marp-gaia":
		return pptTemplateContract{
			DNA:          "Marp Gaia 계열의 발표용 플랫 덱. 큰 제목과 색면으로 멀리서도 바로 읽히게 한다.",
			LayoutSystem: "상단 또는 측면 섹션 바, 플랫 색면, 직선 구분선, 단순 정보판을 사용한다.",
			SlideRhythm:  []string{"cover=큰 제목", "section=색면 전환", "fact=요점 카드", "close=요약 블록"},
			Required:     []string{"플랫 색면", "큰 제목", "명확한 구분선", "섹션 바"},
			Avoid:        []string{"복잡한 질감", "장식적 곡선", "두꺼운 그림자"},
		}
	case "reveal-swiss":
		return pptTemplateContract{
			DNA:          "Reveal.js 감각의 하이컨트라스트 스위스 덱. 선명한 축과 단일 포인트 색으로 발표 흐름을 만든다.",
			LayoutSystem: "검은 면과 밝은 면의 대비, 단단한 그리드, 직선 패널, 비교 축을 중심으로 한다.",
			SlideRhythm:  []string{"cover=고대비 표지", "compare=비교 축", "fact=대형 키워드", "close=검은 엔딩"},
			Required:     []string{"고대비 면 분할", "단일 포인트 색", "직선 패널", "비교 축"},
			Avoid:        []string{"멀티컬러 팔레트", "둥근 말풍선", "가벼운 스타트업 UI"},
		}
	case "master-slate":
		return pptTemplateContract{
			DNA:          "반복 가능한 슬라이드 마스터 기반의 기업형 보고 덱. 상단 레일, 하단 참고 영역, 안정된 플레이스홀더가 핵심이다.",
			LayoutSystem: "고정 상단 레일, 좌우 마스터 그리드, 표/차트 플레이스홀더, 하단 참고 영역을 유지한다.",
			SlideRhythm:  []string{"cover=보고서 표지", "status=현황 표", "matrix=이슈/조치 표", "close=다음 단계"},
			Required:     []string{"반복 상단 레일", "하단 참고 영역", "정렬된 표 패널", "상태 칩"},
			Avoid:        []string{"즉흥적 장식", "슬라이드마다 다른 규칙", "과한 포스터형 변주"},
		}
	default:
		return pptTemplateContract{
			DNA:          "출판 지면처럼 보이는 붉은 편집형 덱. 큰 숫자, 얇은 레일, 비대칭 칼럼으로 권위 있는 문서감을 만든다.",
			LayoutSystem: "12열 편집 그리드, 좌측 대형 타이포그래피, 우측 근거 레일, 하단 출처 캡션을 기본 축으로 삼는다.",
			SlideRhythm:  []string{"cover=대형 제목과 붉은 레일", "evidence=문서형 근거 카드", "flow=얇은 연결선과 번호", "close=큰 결론 문장"},
			Required:     []string{"큰 슬라이드 번호", "붉은 세로/가로 레일", "문서형 근거 박스", "출처 캡션"},
			Avoid:        []string{"회색 앱 대시보드", "유리질/네온 효과", "의미 없는 빈 박스"},
		}
	}
}

func pptTemplateContractBlock(styleID string) string {
	contract := getPPTTemplateContract(styleID)
	var builder strings.Builder
	builder.WriteString("디자인 DNA: ")
	builder.WriteString(contract.DNA)
	builder.WriteString("\n레이아웃 시스템: ")
	builder.WriteString(contract.LayoutSystem)
	builder.WriteString("\n슬라이드 리듬:\n")
	builder.WriteString(bulletBlock(contract.SlideRhythm))
	builder.WriteString("필수 HTML 구조:\n")
	builder.WriteString(bulletBlock(contract.Required))
	builder.WriteString("금지할 패턴:\n")
	builder.WriteString(bulletBlock(contract.Avoid))
	return builder.String()
}

func notebookLMPptTemplateStyle() pptTemplateStyle {
	return pptTemplateStyle{
		Name:        "Red Editorial",
		Benchmark:   "Red-accent publication deck / editorial slide wall",
		Aesthetic:   "따뜻한 종이색 지면 위에 검정 활자, 깊은 붉은 포인트, 큰 숫자, 얇은 레일을 배치하는 출판형 덱. 회색 앱 패널이 아니라 잡지 지면과 전시 패널처럼 보여야 합니다.",
		Background:  "따뜻한 종이색 (#F6F1E7) 기본, 강한 전환 슬라이드는 깊은 레드 (#A9040B) 사용",
		HeadingFont: "Noto Serif KR Bold 또는 SUIT Heavy",
		BodyFont:    "Noto Sans KR 또는 IBM Plex Sans KR",
		Palette: []string{
			"주요 텍스트: #18130F",
			"깊은 붉은 포인트: #A9040B",
			"종이 배경: #F6F1E7",
			"옅은 베이지 패널: #EEE5D4",
			"보조 메타데이터 그레이: #867C6E",
		},
		Elements: []string{
			"큰 슬라이드 번호와 붉은 장식 숫자",
			"얇은 헤더 레일, 작은 메타데이터, 강한 좌측 타이포그래피",
			"베이지 정보 박스와 붉은 인라인 강조",
			"비대칭 12열 편집 그리드",
		},
		Avoid: []string{
			"회색 대시보드 패널",
			"NotebookLM 앱 UI처럼 보이는 카드",
			"과한 블러나 네온 효과",
			"큰 빈 박스",
		},
	}
}

func notebookLMDarkPptTemplateStyle() pptTemplateStyle {
	return pptTemplateStyle{
		Name:        "NotebookLM Night",
		Benchmark:   "NotebookLM dark mode / high-contrast research board",
		Aesthetic:   "NotebookLM 감성을 유지한 어두운 연구 보드 버전. 높은 대비와 절제된 포인트 컬러가 핵심입니다.",
		Background:  "딥 네이비 (#101828) 기본, 강조면은 그래파이트 (#050814) 사용",
		HeadingFont: "SUIT Bold 또는 Noto Serif KR Bold",
		BodyFont:    "IBM Plex Sans KR 또는 Noto Sans KR",
		Palette: []string{
			"주요 텍스트: #F8FAFC",
			"주요 강조 블루: #60A5FA",
			"포인트 앰버: #F59E0B",
			"경고 레드: #F87171",
			"보조 메타데이터 그레이: #94A3B8",
		},
		Elements: []string{
			"큰 헤드라인",
			"어두운 배경과 얕은 패널",
			"소스 칩과 문서 레이어",
			"절제된 블루/앰버 포인트",
		},
		Avoid: []string{
			"알록달록한 멀티컬러 팔레트",
			"과한 유리질 효과",
			"정체를 알 수 없는 플로팅 장식",
		},
	}
}

func forensicPptTemplateStyle() pptTemplateStyle {
	return pptTemplateStyle{
		Name:        "Forensic Claim Board",
		Benchmark:   "Slidev/Marp의 타이포그래피와 PptxGenJS 슬라이드 마스터의 안정된 그리드를 결합한 문서 보드",
		Aesthetic:   "감사 문서, 계약 검토 메모, 비용 청구 패키지를 벽면에 펼친 듯한 정밀한 문서형 덱",
		Background:  "따뜻한 회백색 (#F3F0E8) 기본, 표지/엔딩은 짙은 차콜 (#1C2228) 반전",
		HeadingFont: "SUIT Bold 또는 Noto Sans KR Bold",
		BodyFont:    "Noto Serif KR 또는 IBM Plex Sans KR",
		Palette: []string{
			"주요 텍스트: #1F2328",
			"구조 강조 블루: #245C7A",
			"증빙 강조 앰버: #C48A2A",
			"경고 레드: #A63D40",
			"보조 메타데이터 그레이: #6B7280",
		},
		Elements: []string{
			"문서 썸네일, 페이지 수 배지, 표 구조 와이어프레임, 연결선",
			"숫자를 크게 키운 정보 포스터 처리",
			"표지/엔딩의 풀블리드 문서 레이어",
			"본문의 격자형 정보판 구성",
		},
		Avoid: []string{
			"사진 인물, 스톡 이미지, 화려한 3D 아이콘 금지",
			"해석 과장과 장식 위주의 레이아웃 금지",
		},
	}
}

func getPPTTemplateStyle(styleID string) pptTemplateStyle {
	switch strings.TrimSpace(styleID) {
	case "basic-light":
		return notebookLMPptTemplateStyle()
	case "basic-dark":
		return notebookLMDarkPptTemplateStyle()
	case "forensic-board":
		return forensicPptTemplateStyle()
	case "pentagram-grid":
		return pptTemplateStyle{
			Name:        "Typographic Grid",
			Benchmark:   "Pentagram 계열의 타이포그래피 중심 아이덴티티와 엄격한 정보 위계",
			Aesthetic:   "문장과 그리드가 주인공인 고대비 편집형 덱. 장식보다 정렬, 여백, 글자 크기 차이로 설득합니다.",
			Background:  "화이트 또는 거의 흰 배경 (#FAFAF7), 표지/엔딩은 블랙 (#111111) 반전",
			HeadingFont: "SUIT Heavy 또는 Noto Sans KR Black",
			BodyFont:    "IBM Plex Sans KR 또는 Noto Sans KR",
			Palette: []string{
				"주요 텍스트: #111111",
				"주요 강조 블랙: #111111",
				"포인트 레드: #D92323",
				"보조 그레이: #737373",
				"배경 화이트: #FAFAF7",
			},
			Elements: []string{
				"거대한 제목 블록과 정밀한 baseline grid",
				"흑백 대비와 한 가지 포인트 색",
				"선, 숫자, 짧은 라벨 중심의 정보 구조",
				"60% 이상 여백을 두는 표지와 섹션 장면",
			},
			Avoid: []string{
				"사진 콜라주, 장식 일러스트, 색상 3개 이상 남발 금지",
				"카드 그리드로 여백을 채우는 방식 금지",
			},
		}
	case "fathom-data":
		return pptTemplateStyle{
			Name:        "Scientific Data Narrative",
			Benchmark:   "과학 저널과 데이터 리포트 기반의 정밀한 시각 설명",
			Aesthetic:   "논문/연구 보고서처럼 차분하지만, 차트와 주석이 설계된 고급 데이터 덱",
			Background:  "뉴트럴 화이트 (#F7F8F6) 기본, 차분한 네이비 (#172033) 강조면 사용",
			HeadingFont: "Noto Sans KR Bold",
			BodyFont:    "IBM Plex Sans KR",
			Palette: []string{
				"주요 텍스트: #172033",
				"구조 네이비: #243B5A",
				"데이터 시안: #2B8C99",
				"강조 오렌지: #D9822B",
				"보조 그레이: #6C7480",
			},
			Elements: []string{
				"축이 분명한 차트, 각주, 출처 라벨",
				"산점도/막대/타임라인을 닮은 정보 구조",
				"정밀한 콜아웃과 주석선",
				"데이터 표를 단순화한 근거 패널",
			},
			Avoid: []string{
				"근거 없는 수치 장식과 과장된 그래프 금지",
				"네온, 유리질, 감성적 배경 이미지 금지",
			},
		}
	case "muller-swiss":
		return pptTemplateStyle{
			Name:        "Muller Swiss Grid",
			Benchmark:   "Josef Muller-Brockmann식 스위스 그리드와 모더니스트 포스터",
			Aesthetic:   "정렬, 반복, 비례, 제한된 색상으로 힘을 만드는 모더니스트 덱",
			Background:  "오프화이트 (#F6F4EE) 기본, 블랙 (#111111)과 레드 (#D3362D) 포인트",
			HeadingFont: "SUIT Heavy",
			BodyFont:    "Noto Sans KR",
			Palette: []string{
				"주요 텍스트: #111111",
				"구조 블랙: #111111",
				"포인트 레드: #D3362D",
				"보조 블루: #1F5FA8",
				"보조 그레이: #7A7A7A",
			},
			Elements: []string{
				"12열 그리드를 연상시키는 강한 정렬",
				"큰 숫자, 선형 축, 비례 기반 도형",
				"색면보다 선과 간격으로 만드는 질서",
				"제목과 본문의 3배 이상 크기 대비",
			},
			Avoid: []string{
				"비정렬 플로팅 요소와 둥근 말풍선 금지",
				"부드러운 파스텔/그라데이션 위주의 분위기 금지",
			},
		}
	case "takram-system":
		return pptTemplateStyle{
			Name:        "Takram System Design",
			Benchmark:   "Takram 계열의 제품-리서치-시스템 연결형 디자인 문법",
			Aesthetic:   "조용하고 지적인 제품 전략 문서. 복잡한 시스템을 차분한 다이어그램과 모듈로 설명합니다.",
			Background:  "쿨 화이트 (#F7F8FA)와 잉크 네이비 (#17212B), 낮은 채도의 블루 포인트",
			HeadingFont: "SUIT Bold",
			BodyFont:    "IBM Plex Sans KR",
			Palette: []string{
				"주요 텍스트: #17212B",
				"시스템 블루: #3267A8",
				"보조 틸: #2F8F83",
				"포인트 앰버: #C7902E",
				"보조 그레이: #6B7684",
			},
			Elements: []string{
				"모듈, 흐름도, 시스템 맵, 연결선",
				"제품 스크린/문서/데이터가 함께 놓인 리서치 보드",
				"낮은 대비의 패널과 정교한 라벨",
				"원인-구조-결과를 보여주는 계층형 다이어그램",
			},
			Avoid: []string{
				"마케팅 히어로처럼 과장된 카피 금지",
				"정체 없는 추상 장식이나 과한 미래감 금지",
			},
		}
	case "quiet-minimal":
		return pptTemplateStyle{
			Name:        "Quiet Minimal",
			Benchmark:   "Kenya Hara식 여백, 종이감, 낮은 대비의 미니멀 커뮤니케이션",
			Aesthetic:   "비워서 읽히게 하는 조용한 프리미엄 덱. 문장, 여백, 작은 물성 단서가 주인공입니다.",
			Background:  "따뜻한 종이색 (#F7F2E8), 먹색 텍스트 (#1D1B18), 아주 낮은 채도 포인트",
			HeadingFont: "Noto Serif KR Bold",
			BodyFont:    "Noto Sans KR",
			Palette: []string{
				"주요 텍스트: #1D1B18",
				"종이 배경: #F7F2E8",
				"먹색 강조: #2A2722",
				"옅은 세이지: #A8B5A0",
				"보조 그레이: #8B857A",
			},
			Elements: []string{
				"넓은 여백, 작은 캡션, 얇은 선",
				"한 장에 하나의 개념만 두는 낮은 정보 밀도",
				"종이, 주석, 여백을 활용한 정숙한 위계",
				"표지와 엔딩의 압도적인 비움",
			},
			Avoid: []string{
				"정보를 빽빽하게 채운 대시보드형 구성 금지",
				"강한 네온, 무거운 그림자, 장식 아이콘 금지",
			},
		}
	case "slidev-editorial":
		return pptTemplateStyle{
			Name:        "Slidev Editorial",
			Benchmark:   "Slidev 레이아웃 시스템의 cover / section / two-cols 구성과 테마 기반 타이포그래피 규율",
			Aesthetic:   "세리프 헤드라인과 넓은 여백을 활용하는 편집형 프리미엄 덱",
			Background:  "밝은 아이보리 (#FBF7EF) 기반, 표지/엔딩은 짙은 네이비 (#111827) 반전 허용",
			HeadingFont: "Noto Serif KR Bold",
			BodyFont:    "IBM Plex Sans KR",
			Palette: []string{
				"주요 텍스트: #18212B",
				"주요 강조 블루: #2563EB",
				"포인트 오렌지: #F97316",
				"경고 레드: #BE123C",
				"보조 그레이: #64748B",
			},
			Elements: []string{
				"큰 세리프 타이틀 블록",
				"넓은 여백과 단정한 두 개의 주 패널",
				"포스터형 표지와 절제된 메타데이터 레일",
				"문서 썸네일과 차트를 크게 배치한 편집형 구도",
			},
			Avoid: []string{
				"작은 카드 여러 개를 촘촘히 깔지 말 것",
				"유리질 반투명 패널과 과한 블러 효과 금지",
			},
		}
	case "marp-gaia":
		return pptTemplateStyle{
			Name:        "Marp Gaia",
			Benchmark:   "Marp Gaia 계열의 평평한 색면, 큰 제목, 낮은 장식성",
			Aesthetic:   "플랫한 색면과 직선 구분선으로 읽히는 클린 발표 자료",
			Background:  "오프 화이트 (#F8F9F4) 기본, 짙은 슬레이트 (#0F172A) 강조면 사용",
			HeadingFont: "SUIT Bold",
			BodyFont:    "Noto Sans KR",
			Palette: []string{
				"주요 텍스트: #16202A",
				"주요 강조 틸: #0F766E",
				"포인트 골드: #EAB308",
				"경고 레드: #B91C1C",
				"보조 그레이: #6B7280",
			},
			Elements: []string{
				"플랫한 패널과 색면 분할",
				"직선 구분선과 낮은 그림자",
				"상단 리본 또는 섹션 바",
				"간결한 정보판과 큰 제목",
			},
			Avoid: []string{
				"복잡한 질감과 장식적 곡선 금지",
				"두꺼운 그림자와 과한 입체효과 금지",
			},
		}
	case "reveal-swiss":
		return pptTemplateStyle{
			Name:        "Reveal Swiss",
			Benchmark:   "reveal.js 테마의 높은 대비와 일관된 테마 변수, 스위스 모더니스트 그리드",
			Aesthetic:   "하이컨트라스트와 단단한 정렬이 핵심인 모더니스트 덱",
			Background:  "웜 화이트 (#F7F1E8) 기본, 깊은 블랙 (#101418) 표지/엔딩",
			HeadingFont: "SUIT Bold",
			BodyFont:    "IBM Plex Sans KR",
			Palette: []string{
				"주요 텍스트: #111827",
				"주요 강조 블랙: #111827",
				"포인트 로즈: #D9485F",
				"경고 레드: #991B1B",
				"보조 그레이: #6B7280",
			},
			Elements: []string{
				"단단한 그리드와 선형 정렬",
				"검은 선과 한 가지 포인트 색",
				"절제된 라벨, 숫자, 분할면",
				"라운드보다 직선에 가까운 패널",
			},
			Avoid: []string{
				"알록달록한 멀티컬러 팔레트 금지",
				"둥근 말풍선과 가벼운 스타트업 UI 느낌 금지",
			},
		}
	case "master-slate":
		return pptTemplateStyle{
			Name:        "Master Slate",
			Benchmark:   "PptxGenJS 슬라이드 마스터의 반복 레일, 플레이스홀더 질서, 헤더/푸터 안정성",
			Aesthetic:   "슬라이드 마스터 기반의 안정된 기업형 정보판",
			Background:  "밝은 슬레이트 화이트 (#F5F7FB) 기본, 딥 슬레이트 (#17202A) 반전",
			HeadingFont: "SUIT Bold",
			BodyFont:    "IBM Plex Sans KR",
			Palette: []string{
				"주요 텍스트: #18212B",
				"주요 강조 슬레이트 블루: #34547A",
				"포인트 앰버: #B7791F",
				"경고 레드: #9B2C2C",
				"보조 그레이: #667085",
			},
			Elements: []string{
				"반복되는 상단 레일과 하단 참고 영역",
				"문서 카드와 표, 차트가 안정적으로 정렬된 마스터 그리드",
				"보고서형 표지와 정리형 엔딩",
				"작은 배지보다 큰 플레이스홀더 영역",
			},
			Avoid: []string{
				"즉흥적으로 떠다니는 장식 요소 금지",
				"레이아웃마다 전혀 다른 규칙을 쓰지 말 것",
			},
		}
	default:
		return notebookLMPptTemplateStyle()
	}
}

func pptPrompt(styleID string) string {
	style := getPPTTemplateStyle(styleID)
	paletteBlock := ""
	for _, item := range style.Palette {
		paletteBlock += "- " + item + "\n"
	}
	elementBlock := ""
	for _, item := range style.Elements {
		elementBlock += "- " + item + "\n"
	}
	avoidBlock := ""
	for _, item := range style.Avoid {
		avoidBlock += "- " + item + "\n"
	}

	return renderPromptFile("ppt.md", map[string]string{
		"design_context_contract": designContextContractPrompt(),
		"design_reference_bundle": designPromptReferenceBundle(),
		"ppt_quality_gate":        pptHTMLQualityGatePrompt(),
		"slide_deck_reference":    pptDeckDesignReferencePrompt(),
		"ppt_component_library":   pptPresentationComponentLibraryPrompt(),
		"ppt_element_library":     pptPresentationElementLibraryPrompt(),
		"style_name":              style.Name,
		"style_benchmark":         style.Benchmark,
		"style_aesthetic":         style.Aesthetic,
		"style_background":        style.Background,
		"style_heading_font":      style.HeadingFont,
		"style_body_font":         style.BodyFont,
		"style_palette":           paletteBlock,
		"style_elements":          elementBlock,
		"style_avoid":             avoidBlock,
		"template_contract":       pptTemplateContractBlock(styleID),
	})
}

func customPrompt() string {
	return renderPromptFile("custom.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
	})
}

func insightPrompt() string {
	return renderPromptFile("insight.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
	})
}

func defaultPrompt() string {
	return renderPromptFile("default.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
	})
}

func dataTablePrompt() string {
	return renderPromptFile("data_table.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
		"data_quality":     dataArtifactQualityPrompt(),
	})
}

func dataChartPrompt() string {
	return renderPromptFile("data_chart.md", map[string]string{
		"source_grounding": sourceGroundingPrompt(),
		"data_quality":     dataArtifactQualityPrompt(),
	})
}

// Chat system prompt - Optimized for better context handling and source citation
func chatSystemPrompt() string {
	return mustPromptFile("chat_system.md")
}

// notebookOverviewPrompt generates the prompt for notebook overview (summary + 3 questions)
func notebookOverviewPrompt() string {
	return mustPromptFile("notebook_overview.md")
}
