// 负责人 B。
package com.courseqa.documents.entity;
import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import java.time.Instant;
import lombok.Data;
@Data
@TableName(value = "chunk_embeddings", autoResultMap = true)
public class ChunkEmbeddingEntity {
    @TableId(value = "chunk_id", type = IdType.INPUT)
    private String chunkId;
    @TableField("model")
    private String model;
    @TableField("dimensions")
    private Integer dimensions;
    @TableField("vector")
    private byte[] vector;
    @TableField(value = "created_at", typeHandler = InstantUtcHandler.class)
    private Instant createdAt;
}
