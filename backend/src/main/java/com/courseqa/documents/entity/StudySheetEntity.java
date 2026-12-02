package com.courseqa.documents.entity;

import com.baomidou.mybatisplus.annotation.IdType;
import com.baomidou.mybatisplus.annotation.TableId;
import com.baomidou.mybatisplus.annotation.TableName;
import lombok.Data;

@Data
@TableName("study_sheets")
public class StudySheetEntity {
    @TableId(type = IdType.INPUT)
    private String id;
    private String knowledgeBaseId;
    private String kind;
    private String title;
    private String content;
    private Integer revision;
    private String updatedAt;
}
