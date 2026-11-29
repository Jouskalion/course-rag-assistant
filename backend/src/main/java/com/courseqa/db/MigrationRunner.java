// 负责人 B。
package com.courseqa.db;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;
import org.springframework.jdbc.datasource.init.ScriptUtils;
import java.sql.Connection;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** 按 user_version 顺序执行版本化迁移；旧版本不可覆盖，失败时回滚并停止启动。 */
public final class MigrationRunner {
    private static final String LOCATION = "classpath*:db/migration/V*.sql";
    private static final Pattern VERSION = Pattern.compile("^V(\\d+)__.+\\.sql$");

    private MigrationRunner() {}

    public static void migrate(Connection connection) throws Exception {
        List<Migration> migrations = discover();
        if (migrations.isEmpty()) throw new IllegalStateException("没有找到数据库迁移脚本");
        try (Statement statement = connection.createStatement()) {
            statement.execute("PRAGMA journal_mode=WAL");
            int version = readVersion(statement);
            int latest = migrations.get(migrations.size() - 1).version();
            if (version > latest) throw new IllegalStateException("数据库版本超出当前启动包支持范围");
            if (version == 0) ensureEmpty(statement);
            for (Migration migration : migrations) {
                if (migration.version() <= version) continue;
                apply(connection, statement, migration);
            }
        }
    }

    private static List<Migration> discover() throws Exception {
        Resource[] resources = new PathMatchingResourcePatternResolver(
                MigrationRunner.class.getClassLoader()).getResources(LOCATION);
        List<Migration> migrations = new ArrayList<>();
        Set<Integer> versions = new HashSet<>();
        for (Resource resource : resources) {
            String name = resource.getFilename();
            Matcher matcher = name == null ? null : VERSION.matcher(name);
            if (matcher == null || !matcher.matches()) {
                throw new IllegalStateException("迁移脚本命名不符合 V<版本>__<说明>.sql: " + name);
            }
            int version = Integer.parseInt(matcher.group(1));
            if (!versions.add(version)) throw new IllegalStateException("迁移版本号重复: " + version);
            migrations.add(new Migration(version, resource));
        }
        migrations.sort(Comparator.comparingInt(Migration::version));
        return migrations;
    }

    private static int readVersion(Statement statement) throws Exception {
        try (ResultSet result = statement.executeQuery("PRAGMA user_version")) {
            result.next();
            return result.getInt(1);
        }
    }

    private static void ensureEmpty(Statement statement) throws Exception {
        try (ResultSet result = statement.executeQuery(
                "SELECT count(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")) {
            result.next();
            if (result.getInt(1) > 0) throw new IllegalStateException("未知数据库结构，拒绝覆盖");
        }
    }

    private static void apply(Connection connection, Statement statement, Migration migration) throws Exception {
        connection.setAutoCommit(false);
        try {
            ScriptUtils.executeSqlScript(connection, migration.resource());
            statement.execute("PRAGMA user_version=" + migration.version());
            connection.commit();
        } catch (Exception ex) {
            connection.rollback();
            throw ex;
        } finally {
            connection.setAutoCommit(true);
        }
    }

    private record Migration(int version, Resource resource) {}
}
