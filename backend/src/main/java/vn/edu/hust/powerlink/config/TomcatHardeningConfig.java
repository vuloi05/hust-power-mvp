package vn.edu.hust.powerlink.config;

import org.apache.catalina.Container;
import org.apache.catalina.Service;
import org.apache.catalina.core.StandardHost;
import org.springframework.boot.tomcat.servlet.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods = false)
public class TomcatHardeningConfig {

    @Bean
    public WebServerFactoryCustomizer<TomcatServletWebServerFactory> tomcatErrorReportCustomizer() {
        return factory -> factory.addServerCustomizers(server -> {
            for (Service service : server.findServices()) {
                Container engine = service.getContainer();
                if (engine == null) {
                    continue;
                }
                for (Container child : engine.findChildren()) {
                    if (child instanceof StandardHost host) {
                        host.setErrorReportValveClass(OwaspProblemErrorReportValve.class.getName());
                    }
                }
            }
        });
    }
}
