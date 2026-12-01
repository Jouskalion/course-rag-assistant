// 生成文件；字段修改请先改 contracts/openapi.json。负责人 B。
package com.courseqa.contracts.dto;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.courseqa.common.CodePointLength;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import java.util.UUID;
import java.time.Instant;

public record MapTopic(
        @JsonProperty("title") @NotNull @CodePointLength(min=1, max=500) String title,
        @JsonProperty("notes") @NotNull @CodePointLength(min=0, max=16000) String notes,
        @JsonProperty("sources") @NotNull @Size(min=0, max=2000) @Valid List<MapSource> sources,
        @JsonProperty("children") @NotNull @Size(min=0, max=2500) @Valid List<MapTopic> children
) {
    public MapTopic {
        sources = sources == null ? null : List.copyOf(sources);
        children = children == null ? null : List.copyOf(children);
    }
}
