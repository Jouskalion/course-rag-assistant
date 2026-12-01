// 生成文件；字段修改请先改 contracts/openapi.json。负责人 B。
package com.courseqa.contracts.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.courseqa.common.CodePointLength;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;
import java.time.Instant;

public record SlideOutline(
        @JsonProperty("document_id") @NotNull UUID documentId,
        @JsonProperty("file_name") @NotNull String fileName,
        @JsonProperty("pages") @NotNull @Valid List<DocumentPage> pages
) {
    public SlideOutline {
        pages = pages == null ? null : List.copyOf(pages);
    }
}
