export const publicWebUrl = "https://www.gov.br/anpd/pt-br/fonte-sintetica";
export function webResearchResponse(url = publicWebUrl) {
  const text = "Orientação pública sintética para conferência. [1]";
  return {
    status: "completed",
    output: [
      {
        type: "web_search_call",
        status: "completed",
        action: { type: "search", sources: [{ type: "url", url }] }
      },
      {
        type: "message",
        status: "completed",
        role: "assistant",
        content: [
          {
            type: "output_text",
            text,
            annotations: [
              {
                type: "url_citation",
                start_index: text.indexOf("[1]"),
                end_index: text.length,
                url,
                title: "Fonte sintética"
              }
            ]
          }
        ]
      }
    ],
    usage: {
      input_tokens: 100,
      output_tokens: 30,
      input_tokens_details: { cached_tokens: 0, cache_write_tokens: 0 }
    }
  };
}
