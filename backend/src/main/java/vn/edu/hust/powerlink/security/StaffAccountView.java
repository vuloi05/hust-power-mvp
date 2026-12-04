package vn.edu.hust.powerlink.security;

public interface StaffAccountView {

    String getUsername();

    String getPasswordHash();

    String getRole();

    Long getCounterId();

    String getCounterCode();

    boolean isActive();
}
