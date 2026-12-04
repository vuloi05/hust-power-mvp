package vn.edu.hust.powerlink.mail;

@FunctionalInterface
public interface MailSender {

    void send(MailMessage message);
}
