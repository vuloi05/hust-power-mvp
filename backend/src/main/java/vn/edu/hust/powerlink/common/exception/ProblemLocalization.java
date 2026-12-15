package vn.edu.hust.powerlink.common.exception;

import java.util.Map;

final class ProblemLocalization {

    private static final String LANG_VI = "vi";
    private static final String LANG_JA = "ja";

    private static final LocalizedCopy DEFAULT_COPY = new LocalizedCopy(
            "Lỗi hệ thống",
            "Internal server error",
            "サーバー内部エラー",
            "Đã xảy ra lỗi không mong muốn. Vui lòng thử lại sau.",
            "An unexpected error occurred. Please try again later.",
            "予期しないエラーが発生しました。しばらくしてから再度お試しください。"
    );

    private static final Map<String, LocalizedCopy> MESSAGES = Map.ofEntries(
            Map.entry("VALIDATION_ERROR", new LocalizedCopy(
                    "Dữ liệu yêu cầu không hợp lệ",
                    "Request validation failed",
                    "リクエストの検証に失敗しました",
                    "Một hoặc nhiều trường hoặc tiêu đề không hợp lệ.",
                    "One or more request fields or headers failed validation.",
                    "1つ以上の入力項目またはヘッダーが正しくありません。"
            )),
            Map.entry("UNAUTHORIZED_STAFF", new LocalizedCopy(
                    "Chưa xác thực nhân viên quầy",
                    "Staff authentication required",
                    "スタッフ認証が必要です",
                    "Thông tin đăng nhập hoặc mã xác thực không hợp lệ.",
                    "Invalid credentials or missing/expired Bearer token.",
                    "認証情報が無効、またはBearerトークンが不足・期限切れです。"
            )),
            Map.entry("INVALID_CREDENTIALS", new LocalizedCopy(
                    "Sai tên đăng nhập hoặc mật khẩu",
                    "Invalid username or password",
                    "ユーザー名またはパスワードが正しくありません",
                    "Tên đăng nhập hoặc mật khẩu không đúng, hoặc tài khoản đã bị vô hiệu hóa.",
                    "The username or password is incorrect, or the account has been disabled.",
                    "ユーザー名またはパスワードが誤っているか、アカウントが無効化されています。"
            )),
            Map.entry("INVALID_RESET_CODE", new LocalizedCopy(
                    "Mã đặt lại mật khẩu không hợp lệ",
                    "Invalid or expired reset code",
                    "再設定コードが無効または期限切れです",
                    "Mã đặt lại mật khẩu không đúng, đã hết hạn hoặc đã vượt quá số lần thử cho phép.",
                    "The password reset code is invalid, expired, or has exceeded the maximum attempts.",
                    "パスワード再設定コードが正しくないか、有効期限切れ、または試行回数上限を超えました。"
            )),
            Map.entry("MAIL_DELIVERY_FAILED", new LocalizedCopy(
                    "Không thể gửi email xác nhận",
                    "Unable to deliver verification email",
                    "確認メールを送信できません",
                    "Hệ thống tạm thời không gửi được email đặt lại mật khẩu. Vui lòng thử lại sau.",
                    "The system could not deliver the password reset email right now. Please try again later.",
                    "現在、パスワード再設定メールを送信できません。しばらくしてから再度お試しください。"
            )),
            Map.entry("DUPLICATE_USER", new LocalizedCopy(
                    "Tài khoản hoặc mã sinh viên đã tồn tại",
                    "User or student code already exists",
                    "ユーザー名または学籍番号が既に存在します",
                    "Tên đăng nhập hoặc mã sinh viên đã được đăng ký trong hệ thống.",
                    "The specified username or student code is already registered.",
                    "指定されたユーザー名または学籍番号は既に登録されています。"
            )),
            Map.entry("FORBIDDEN_STUDENT_SCOPE", new LocalizedCopy(
                    "Không có quyền truy cập phạm vi sinh viên",
                    "Access to student scope forbidden",
                    "学生スコープへのアクセスが禁止されています",
                    "Mã sinh viên hoặc vai trò không khớp với tài nguyên được yêu cầu.",
                    "Caller identity or role does not match the requested resource scope.",
                    "要求されたリソースの学生スコープまたは権限が一致しません。"
            )),
            Map.entry("FORBIDDEN_WALK_IN_DISABLED", new LocalizedCopy(
                    "Quầy hiện tắt cho mượn trực tiếp",
                    "Walk-in checkout disabled",
                    "未登録学生の窓口貸出は無効です",
                    "Quầy hiện tắt cho mượn trực tiếp đối với sinh viên chưa đăng ký tài khoản "
                            + "(vui lòng đăng ký hoặc giữ pin 5 phút trước).",
                    "Walk-in checkout is currently disabled for unregistered students "
                            + "(please register or place a 5-minute hold first).",
                    "現在、未登録学生向けの直接貸出は無効です"
                            + "（事前にアカウント登録または5分間の仮予約を行ってください）。"
            )),
            Map.entry("CONFLICT_WRONG_COUNTER", new LocalizedCopy(
                    "Phiếu giữ chỗ thuộc về quầy khác",
                    "Reservation belongs to another counter",
                    "別カウンターの仮予約です",
                    "Phiếu giữ chỗ này thuộc về quầy khác; không thể giao pin từ quầy hiện tại.",
                    "This hold belongs to a different counter and cannot be checked out here.",
                    "この仮予約は別のカウンターで作成されたため、現在のカウンターでは貸出できません。"
            )),
            Map.entry("FORBIDDEN_COUNTER_SCOPE", new LocalizedCopy(
                    "Thao tác ngoài phạm vi quầy được phân công",
                    "Counter scope forbidden",
                    "担当外のカウンター操作は禁止されています",
                    "Tài khoản nhân viên chỉ được phép thao tác trên quầy trực được phân công.",
                    "Staff accounts are restricted to operations on their assigned lending counter.",
                    "スタッフアカウントは割り当てられたカウンターでのみ操作できます。"
            )),
            Map.entry("RESOURCE_NOT_FOUND", new LocalizedCopy(
                    "Không tìm thấy tài nguyên",
                    "Resource not found",
                    "リソースが見つかりません",
                    "Không tìm thấy phòng, bàn, quầy hoặc giao dịch được yêu cầu.",
                    "The requested room, desk, counter, hold, or loan was not found.",
                    "指定された教室・座席・カウンター・予約・貸出が見つかりません。"
            )),
            Map.entry("OUT_OF_STOCK", new LocalizedCopy(
                    "Quầy đã hết pin dự phòng 100W",
                    "Counter out of 100W power banks",
                    "100Wモバイルバッテリーの在庫切れ",
                    "Quầy hiện không còn đủ pin hoặc dây nối dài khả dụng.",
                    "The selected counter does not have enough available stock.",
                    "選択したカウンターに十分な在庫がありません。"
            )),
            Map.entry("NO_FREE_PORTS", new LocalizedCopy(
                    "Bàn học không còn đủ cổng cắm trống",
                    "No free power ports available",
                    "空きコンセントがありません",
                    "Bàn học đã chọn không còn đủ cổng điện trống.",
                    "The selected desk does not have enough free outlet ports.",
                    "選択した座席に十分な空きポートがありません。"
            )),
            Map.entry("ACTIVE_LIMIT_REACHED", new LocalizedCopy(
                    "Đã đạt giới hạn đang hoạt động",
                    "Active limit reached",
                    "同時利用の上限に達しました",
                    "Mỗi sinh viên chỉ được giữ tối đa 1 chỗ ngồi, 1 giữ chỗ pin hoặc 1 lượt mượn.",
                    "Each student may hold at most one active desk, hold, or loan at a time.",
                    "同時に利用できる座席・仮予約・貸出は各1件までです。"
            )),
            Map.entry("HOLD_EXPIRED", new LocalizedCopy(
                    "Mã giữ pin 5 phút đã hết hạn",
                    "Quick hold has expired",
                    "仮予約の有効期限が切れました",
                    "Lượt giữ pin đã hết hạn hoặc không còn ở trạng thái chờ nhận.",
                    "The quick hold has expired or is no longer active.",
                    "仮予約の期限が切れたか、すでに無効になっています。"
            )),
            Map.entry("INVALID_STATE_TRANSITION", new LocalizedCopy(
                    "Chuyển trạng thái không hợp lệ",
                    "Invalid state transition",
                    "不正な状態遷移です",
                    "Không thể thực hiện thao tác ở trạng thái hiện tại.",
                    "This action cannot be performed in the current state.",
                    "現在の状態ではこの操作を実行できません。"
            )),
            Map.entry("RATE_LIMIT_EXCEEDED", new LocalizedCopy(
                    "Quá giới hạn tần suất yêu cầu",
                    "Rate limit exceeded",
                    "リクエスト回数の上限を超えました",
                    "Bạn đã gửi quá nhiều yêu cầu. Vui lòng đợi trước khi thử lại.",
                    "Too many requests sent. Please wait before retrying.",
                    "リクエストが多すぎます。しばらく待ってから再試行してください。"
            )),
            Map.entry("METHOD_NOT_ALLOWED", new LocalizedCopy(
                    "Phương thức HTTP không được hỗ trợ",
                    "Method not allowed",
                    "許可されていないHTTPメソッドです",
                    "Phương thức HTTP không hợp lệ cho đường dẫn này.",
                    "The HTTP method is not supported for this endpoint.",
                    "このエンドポイントでは指定されたHTTPメソッドはサポートされていません。"
            )),
            Map.entry("NOT_ACCEPTABLE", new LocalizedCopy(
                    "Định dạng phản hồi không được hỗ trợ",
                    "Not acceptable media type",
                    "受け入れ可能なメディアタイプではありません",
                    "Máy chủ chỉ hỗ trợ phản hồi định dạng JSON cho điểm cuối API này.",
                    "The requested Accept media type is not supported; this API produces JSON responses.",
                    "要求されたAcceptヘッダーの形式には対応していません。このAPIはJSON形式で応答します。"
            )),
            Map.entry("UNSUPPORTED_MEDIA_TYPE", new LocalizedCopy(
                    "Loại nội dung yêu cầu không được hỗ trợ",
                    "Unsupported media type",
                    "サポートされていないメディアタイプです",
                    "Vui lòng gửi dữ liệu yêu cầu với tiêu đề Content-Type là application/json.",
                    "The request Content-Type is not supported; please send application/json.",
                    "指定されたContent-Typeには対応していません。application/json形式で送信してください。"
            )),
            Map.entry("CURRENT_PASSWORD_INVALID", new LocalizedCopy(
                    "Mật khẩu hiện tại không đúng",
                    "Current password is incorrect",
                    "現在のパスワードが正しくありません",
                    "Mật khẩu hiện tại không khớp. Vui lòng kiểm tra lại và thử lại.",
                    "The current password you entered is incorrect. Please check and try again.",
                    "入力された現在のパスワードが正しくありません。確認してもう一度お試しください。"
            )),
            Map.entry("PASSWORD_REUSE", new LocalizedCopy(
                    "Mật khẩu mới trùng với mật khẩu hiện tại",
                    "New password must differ from current password",
                    "新しいパスワードは現在のパスワードと異なる必要があります",
                    "Vui lòng chọn mật khẩu mới khác với mật khẩu hiện tại của bạn.",
                    "Please choose a new password that is different from your current password.",
                    "現在のパスワードとは異なる新しいパスワードを設定してください。"
            )),
            Map.entry("PASSWORD_TOO_WEAK", new LocalizedCopy(
                    "Mật khẩu mới chưa đủ mạnh",
                    "New password does not meet security policy",
                    "新しいパスワードがセキュリティ要件を満たしていません",
                    "Mật khẩu phải dài 8–72 ký tự, không trùng tên đăng nhập/MSSV hoặc mật khẩu phổ biến.",
                    "Password must be 8–72 bytes, not contain username/student code, "
                            + "and not be a common password.",
                    "パスワードは8〜72バイトで、ユーザー名・学籍番号や一般的な文字列を含めないでください。"
            )),
            Map.entry("PASSWORD_SETUP_REQUIRED", new LocalizedCopy(
                    "Tài khoản cần thiết lập mật khẩu lần đầu",
                    "Initial password setup required",
                    "初期パスワードの設定が必要です",
                    "Tài khoản này chưa có mật khẩu nội bộ. Vui lòng dùng tính năng thiết lập mật khẩu.",
                    "This account has no local password yet. "
                            + "Please use the initial password setup flow.",
                    "このアカウントにはローカルパスワードが未設定です。初期パスワード設定を行ってください。"
            )),
            Map.entry("EMAIL_NOT_VERIFIED", new LocalizedCopy(
                    "Email chưa được xác minh",
                    "Email not verified",
                    "メール未認証",
                    "Vui lòng xác minh địa chỉ email trường trước khi đăng nhập.",
                    "Please verify your HUST school email address before signing in.",
                    "サインインする前に大学のメールアドレスを認証してください。"
            )),
            Map.entry("EMAIL_VERIFICATION_INVALID", new LocalizedCopy(
                    "Liên kết xác minh email không hợp lệ",
                    "Invalid or expired verification link",
                    "メール認証リンクが無効です",
                    "Liên kết xác minh email không đúng, đã được sử dụng hoặc đã hết hạn.",
                    "The email verification link is invalid, already used, or has expired.",
                    "メール認証リンクが無効、使用済み、または有効期限切れです。"
            )),
            Map.entry("INVALID_HUST_EMAIL_DOMAIN", new LocalizedCopy(
                    "Email không thuộc tên miền sinh viên HUST",
                    "Invalid HUST student email domain",
                    "許可されていないメールアドレスです",
                    "Vui lòng sử dụng địa chỉ email sinh viên HUST thuộc tên miền được phép.",
                    "Please use an email address from an allowed HUST student domain.",
                    "許可されたHUST学生用ドメインのメールアドレスを使用してください。"
            )),
            Map.entry("EMAIL_STUDENT_CODE_MISMATCH", new LocalizedCopy(
                    "Email chưa khớp với mã số sinh viên",
                    "Email does not match student code",
                    "メールと学籍番号が一致しません",
                    "Phần tên email sinh viên HUST phải chứa 6 chữ số cuối của mã số sinh viên.",
                    "The HUST email local part must contain the last 6 digits of your student code.",
                    "HUST学生メールのローカル部には学籍番号の下6桁が含まれている必要があります。"
            )),
            Map.entry("STUDENT_CODE_CONFLICT", new LocalizedCopy(
                    "Mã số sinh viên không khả dụng",
                    "Student code unavailable",
                    "この学籍番号は使用できません",
                    "Không thể hoàn tất liên kết với mã số sinh viên này. "
                            + "Vui lòng kiểm tra lại hoặc liên hệ quầy hỗ trợ.",
                    "Unable to complete onboarding with this student code. "
                            + "Please verify your code or contact support.",
                    "この学籍番号では連携を完了できませんでした。番号を確認するかサポート窓口へお問い合わせください。"
            )),
            Map.entry("EXTENSION_WINDOW_NOT_OPEN", new LocalizedCopy(
                    "Chưa đến cửa sổ gia hạn 5 phút cuối",
                    "Extension window is not open yet",
                    "延長可能な残り時間ウィンドウ外です",
                    "Chỉ có thể gia hạn lượt mượn trong 5 phút cuối trước hạn trả.",
                    "Loans can only be extended within the final 5 minutes before the due time.",
                    "貸出の延長は返却期限の残り5分以内でのみ行えます。"
            )),
            Map.entry("MEDIA_UPLOAD_NOT_CONFIGURED", new LocalizedCopy(
                    "Tính năng tải ảnh đại diện chưa được cấu hình",
                    "Avatar upload is not configured",
                    "アバターアップロード機能が未設定です",
                    "Máy chủ chưa cấu hình dịch vụ lưu trữ ảnh đại diện.",
                    "The server has not configured cloud media storage for avatar uploads.",
                    "サーバーにアバター画像ストレージが設定されていません。"
            )),
            Map.entry("MEDIA_UPLOAD_FAILED", new LocalizedCopy(
                    "Không thể tải ảnh đại diện lúc này",
                    "Media upload failed",
                    "メディアのアップロードに失敗しました",
                    "Dịch vụ lưu trữ ảnh tạm thời gián đoạn. Vui lòng thử lại sau.",
                    "The media storage service is temporarily unavailable. Please try again later.",
                    "メディアストレージサービスが一時的に利用できません。しばらくしてから再試行してください。"
            )),
            Map.entry("PAYLOAD_TOO_LARGE", new LocalizedCopy(
                    "Tệp tải lên vượt quá dung lượng cho phép",
                    "Uploaded payload exceeds size limit",
                    "アップロードされたファイルがサイズ上限を超えています",
                    "Kích thước tệp ảnh đại diện không được vượt quá 2 MB.",
                    "The uploaded avatar file must not exceed 2 MB.",
                    "アップロードするアバター画像は2MB以下にしてください。"
            )),
            Map.entry("VISION_STREAM_UNAVAILABLE", new LocalizedCopy(
                    "Luồng camera phòng tạm thời không khả dụng",
                    "Room camera stream unavailable",
                    "教室カメラストリームは利用できません",
                    "Camera mô phỏng đang tắt, ngoại tuyến hoặc nguồn không phải chế độ thử nghiệm.",
                    "The room camera stream is disabled, offline, or refused by fail-closed policy.",
                    "教室カメラストリームは無効・オフライン、またはフェイルクローズにより停止中です。"
            )),
            Map.entry("INTERNAL_ERROR", DEFAULT_COPY)
    );

    private ProblemLocalization() {
    }

    static String titleFor(String code, String language) {
        LocalizedCopy copy = MESSAGES.getOrDefault(code, DEFAULT_COPY);
        return switch (language) {
            case LANG_VI -> copy.viTitle();
            case LANG_JA -> copy.jaTitle();
            default -> copy.enTitle();
        };
    }

    static String detailFor(String code, String language) {
        LocalizedCopy copy = MESSAGES.getOrDefault(code, DEFAULT_COPY);
        return switch (language) {
            case LANG_VI -> copy.viDetail();
            case LANG_JA -> copy.jaDetail();
            default -> copy.enDetail();
        };
    }

    private record LocalizedCopy(
            String viTitle,
            String enTitle,
            String jaTitle,
            String viDetail,
            String enDetail,
            String jaDetail
    ) {
    }
}
