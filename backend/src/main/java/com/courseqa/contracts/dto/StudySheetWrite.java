// 生成文件；字段修改请先改 contracts/openapi.json。负责人 B。
package com.courseqa.contracts.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.courseqa.common.CodePointLength;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;
import java.time.Instant;

public record StudySheetWrite(
        @JsonProperty("kind") @NotNull @Pattern(regexp="assignment|comparison|syllabus|lab|region") String kind,
        @JsonProperty("title") @NotNull @CodePointLength(min=1, max=100) String title,
        @JsonProperty("expected_revision") @NotNull @Min(0) Integer expectedRevision,
        @JsonProperty("content") @NotNull @CodePointLength(min=2, max=1900000) String content
) {
}
