package com.courseqa.documents.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

@Data
@TableName("course_mind_maps")
public class MindMapEntity {
    @TableId(type = IdType.INPUT)
    private String id;
    private String knowledgeBaseId;
    private String title;
    private String rootJson;
    private String createdAt;
}
