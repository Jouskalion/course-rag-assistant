package com.courseqa.db;

import com.zaxxer.hikari.HikariDataSource;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.channels.FileChannel;
import java.nio.channels.FileLock;
import java.nio.channels.OverlappingFileLockException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import javax.sql.DataSource;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.sqlite.SQLiteConfig;

@Configuration
public class DatabaseConfig {
    @Bean
    public DataSource dataSource(@Value("${app.home}") String appHome,
            @Value("${app.data-dir}") String dataDir) throws Exception {
        Path data = Path.of(appHome).toAbsolutePath().resolve(dataDir).normalize();
        Files.createDirectories(data);

        // Recovery may change active imports and turns. Only the owner of this directory may run it.
        FileLock ownership = lockDirectory(data);
        var source = new HikariDataSource() {
            @Override
            public synchronized void close() {
                try {
                    super.close();
                } finally {
                    try {
                        ownership.channel().close();
                    } catch (IOException ex) {
                        throw new UncheckedIOException(ex);
                    }
                }
            }
        };
        try {
            var sqlite = new SQLiteConfig();
            sqlite.enforceForeignKeys(true);
            sqlite.setBusyTimeout(5000);
            source.setJdbcUrl("jdbc:sqlite:" + data.resolve("courseqa.db"));
            source.setDataSourceProperties(sqlite.toProperties());
            source.setMaximumPoolSize(4);
            try (var connection = source.getConnection()) {
                MigrationRunner.migrate(connection);
            }
            return source;
        } catch (Exception | Error failure) {
            source.close();
            throw failure;
        }
    }

    private static FileLock lockDirectory(Path data) throws IOException {
        // Keep the lock file in place across runs. Closing the channel (including on process exit) releases ownership.
        FileChannel channel = FileChannel.open(data.resolve("courseqa.lock"),
                StandardOpenOption.CREATE, StandardOpenOption.WRITE);
        try {
            FileLock lock = channel.tryLock();
            if (lock != null) return lock;
        } catch (OverlappingFileLockException busy) {
            // Another application context in this JVM already owns the same directory.
        } catch (IOException | RuntimeException failure) {
            channel.close();
            throw failure;
        }
        channel.close();
        throw new IOException("课程数据目录已被其他服务占用：" + data);
    }
}
