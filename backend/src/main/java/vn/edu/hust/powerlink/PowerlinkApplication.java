package vn.edu.hust.powerlink;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class PowerlinkApplication {

    public static void main(String[] args) {
        SpringApplication.run(PowerlinkApplication.class, args);
    }
}
