// 负责人 B。
package com.courseqa.documents.entity;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.Instant;
import lombok.Data;
@Data
@TableName(value = "import_jobs", autoResultMap = true)
public class ImportJobEntity {
    @TableId(value = "id", type = IdType.INPUT)
    private String id;
    @TableField("document_id")
    private String documentId;
    @TableField("status")
    private String status;
    @TableField("stage")
    private String stage;
    @TableField("pages_processed")
    private Integer pagesProcessed;
    @TableField("pages_total")
    private Integer pagesTotal;
    @TableField("chunks_embedded")
    private Integer chunksEmbedded;
    @TableField("chunks_total")
    private Integer chunksTotal;
    @TableField("error_json")
    private String errorJson;
    @TableField(value = "created_at", typeHandler = InstantUtcHandler.class)
    private Instant createdAt;
    @TableField(value = "started_at", typeHandler = InstantUtcHandler.class)
    private Instant startedAt;
    @TableField(value = "finished_at", typeHandler = InstantUtcHandler.class)
    private Instant finishedAt;
}
