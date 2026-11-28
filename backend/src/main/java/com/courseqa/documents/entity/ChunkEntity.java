// 负责人 B。
package com.courseqa.documents.entity;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.Instant;
import lombok.Data;
@Data
@TableName(value = "chunks", autoResultMap = true)
public class ChunkEntity {
    @TableId(value = "id", type = IdType.INPUT)
    private String id;
    @TableField("document_id")
    private String documentId;
    @TableField("ordinal")
    private Integer ordinal;
    @TableField("page_no")
    private Integer pageNo;
    @TableField("char_start")
    private Integer charStart;
    @TableField("char_end")
    private Integer charEnd;
    @TableField("text")
    private String text;
    @TableField("search_text")
    private String searchText;
    @TableField(value = "created_at", typeHandler = InstantUtcHandler.class)
    private Instant createdAt;
}
