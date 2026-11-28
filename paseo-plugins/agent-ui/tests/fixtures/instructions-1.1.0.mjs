// Message arrays extracted from the instructions at 769763b.
export const legacyExamples = [
  [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "decision-1",
        "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
        "components": [
          {
            "id": "root",
            "component": "ChoicePicker",
            "label": "어느 방식으로 진행할까요?",
            "value": [],
            "options": [
              {
                "label": "먼저 시험",
                "value": "trial"
              },
              {
                "label": "바로 적용",
                "value": "apply"
              }
            ],
            "@metadata": {
              "extensions": {
                "agentUiChoiceHints": {
                  "trial": {
                    "description": "작은 범위에서 먼저 확인합니다.",
                    "recommended": true
                  },
                  "apply": {
                    "description": "전체에 적용합니다."
                  }
                }
              }
            }
          }
        ],
        "dataModel": {}
      }
    }
  ],
  [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "input-1",
        "catalogId": "urn:agent-ui:catalog:1",
        "components": [
          {
            "id": "root",
            "component": "Column",
            "children": [
              "scope",
              "approval",
              "verdicts"
            ]
          },
          {
            "id": "scope",
            "component": "ChoicePicker",
            "label": "어떤 항목을 검토할까요?",
            "variant": "multipleSelection",
            "value": {
              "@path": "/scope"
            },
            "@checks": [
              {
                "condition": {
                  "@call": "required",
                  "args": {
                    "value": {
                      "@path": "/scope"
                    }
                  }
                },
                "message": "검토할 항목을 골라 주세요."
              }
            ],
            "options": [
              {
                "label": "문구",
                "value": "copy"
              },
              {
                "label": "배치",
                "value": "layout"
              }
            ]
          },
          {
            "id": "approval",
            "component": "ApprovalCard",
            "question": "검토 초안을 만들까요?",
            "operation": "검토-초안.md 파일 새로 작성",
            "target": "docs 폴더",
            "reversible": true
          },
          {
            "id": "verdicts",
            "component": "VerdictList",
            "question": "검토 의견을 어떻게 처리할까요?",
            "options": [
              {
                "id": "keep",
                "label": "반영"
              },
              {
                "id": "hold",
                "label": "보류"
              }
            ],
            "items": [
              {
                "id": "title",
                "label": "제목 수정",
                "description": "제목을 짧게 다듬습니다."
              },
              {
                "id": "order",
                "label": "항목 순서 정리"
              }
            ]
          }
        ],
        "dataModel": {
          "scope": []
        }
      }
    }
  ],
  [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "status-1",
        "catalogId": "urn:agent-ui:catalog:1",
        "components": [
          {
            "id": "root",
            "component": "ResultStatusList",
            "items": [
              {
                "label": "문구 검사",
                "status": "통과",
                "kind": "success"
              },
              {
                "label": "배치 검사",
                "status": "추가 확인 필요",
                "kind": "warning"
              }
            ]
          }
        ],
        "dataModel": {}
      }
    }
  ],
  [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "compare-1",
        "catalogId": "urn:agent-ui:catalog:1",
        "components": [
          {
            "id": "root",
            "component": "Column",
            "children": [
              "table",
              "choice"
            ]
          },
          {
            "id": "table",
            "component": "ComparisonTable",
            "targets": [
              "안 A",
              "안 B"
            ],
            "rows": [
              {
                "criterion": "검토 범위",
                "cells": [
                  "문구",
                  "문구와 배치"
                ]
              }
            ]
          },
          {
            "id": "choice",
            "component": "ChoicePicker",
            "label": "어느 안을 검토할까요?",
            "value": [],
            "options": [
              {
                "label": "안 A",
                "value": "a"
              },
              {
                "label": "안 B",
                "value": "b"
              }
            ]
          }
        ],
        "dataModel": {}
      }
    }
  ],
  [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "diagram-1",
        "catalogId": "urn:agent-ui:catalog:1",
        "components": [
          {
            "id": "root",
            "component": "Diagram",
            "source": "flowchart TD\nA[초안 작성] -->|검토 요청| B[검토]\nB --> C[완료]"
          }
        ],
        "dataModel": {}
      }
    }
  ],
  [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "visual-1",
        "catalogId": "urn:agent-ui:catalog:1",
        "components": [
          {
            "id": "root",
            "component": "Column",
            "children": [
              "chart",
              "stats"
            ]
          },
          {
            "id": "chart",
            "component": "Chart",
            "type": "bar",
            "title": "처리 시간",
            "unit": "초",
            "series": [
              {
                "label": "처리 시간",
                "points": [
                  {
                    "x": "변경 전",
                    "y": 5
                  },
                  {
                    "x": "변경 후",
                    "y": 2
                  }
                ]
              }
            ]
          },
          {
            "id": "stats",
            "component": "StatTiles",
            "items": [
              {
                "value": "3초",
                "label": "단축 시간"
              }
            ]
          }
        ],
        "dataModel": {}
      }
    }
  ]
];

export const exampleCardTitles = {
  ResultStatusList: "화면 검토 결과",
  Diagram: "초안 검토 절차",
  StatTiles: "처리 시간 개선 요약",
};
