// 负责人 B。
package com.courseqa.documents.entity;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;
@Data
@TableName("document_pages")
public class DocumentPageEntity {
    @TableId(value = "id", type = IdType.INPUT)
    private String id;
    @TableField("document_id")
    private String documentId;
    @TableField("page_no")
    private Integer pageNo;
    @TableField("text")
    private String text;
    @TableField("char_count")
    private Integer charCount;
    @TableField("extraction_status")
    private String extractionStatus;
}
