// SPDX-License-Identifier: Apache-2.0
//! The languages that the player chose in the system, the preferred one first. The script engine of this host knows
//! none of them, so a game that starts in the language of its player asks here.

/// Tags such as `zh-Hans-CN,en-US`, with a comma between two. Empty where the system tells none.
pub fn preferred() -> String {
    system().join(",")
}

#[cfg(target_os = "macos")]
fn system() -> Vec<String> {
    let tags = unsafe { objc2_foundation::NSLocale::preferredLanguages() };
    tags.iter().map(|tag| tag.to_string()).collect()
}

#[cfg(windows)]
fn system() -> Vec<String> {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetUserPreferredUILanguages(flags: u32, count: *mut u32, names: *mut u16, units: *mut u32) -> i32;
    }
    const MUI_LANGUAGE_NAME: u32 = 8;
    let (mut count, mut units) = (0u32, 0u32);
    let mut names = Vec::new();
    // First how long the names are, then the names: each ends with a zero.
    let told = unsafe {
        GetUserPreferredUILanguages(MUI_LANGUAGE_NAME, &mut count, std::ptr::null_mut(), &mut units) != 0 && units <= 4096 && {
            names.resize(units as usize, 0u16);
            GetUserPreferredUILanguages(MUI_LANGUAGE_NAME, &mut count, names.as_mut_ptr(), &mut units) != 0
        }
    };
    if !told {
        return Vec::new();
    }
    String::from_utf16_lossy(&names).split('\0').filter(|name| !name.is_empty()).map(str::to_string).collect()
}

#[cfg(not(any(target_os = "macos", windows)))]
fn system() -> Vec<String> {
    from_environment(|name| std::env::var(name).ok())
}

/// The language that a POSIX system says its messages in, after those that `LANGUAGE` prefers to it.
#[cfg(any(test, not(any(target_os = "macos", windows))))]
fn from_environment(read: impl Fn(&str) -> Option<String>) -> Vec<String> {
    let tag = |locale: &str| {
        let name = locale.split(['.', '@']).next().unwrap_or_default().replace('_', "-");
        (!matches!(name.as_str(), "" | "C" | "POSIX")).then_some(name)
    };
    let set = |name: &str| read(name).filter(|value| !value.is_empty());
    let Some(locale) = set("LC_ALL").or_else(|| set("LC_MESSAGES")).or_else(|| set("LANG")).as_deref().and_then(tag) else {
        return Vec::new();
    };
    let mut tags: Vec<String> = set("LANGUAGE").unwrap_or_default().split(':').filter_map(tag).collect();
    if !tags.contains(&locale) {
        tags.push(locale);
    }
    tags
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_posix_system_tells_the_language_of_its_messages() {
        let told = |values: &[(&str, &str)]| {
            from_environment(|name| values.iter().find(|(key, _)| *key == name).map(|(_, value)| value.to_string())).join(",")
        };
        assert_eq!(told(&[("LANG", "zh_CN.UTF-8")]), "zh-CN");
        assert_eq!(told(&[("LANG", "zh_CN.UTF-8"), ("LC_ALL", "de_DE@euro")]), "de-DE");
        assert_eq!(told(&[("LANG", "en_US.UTF-8"), ("LC_ALL", ""), ("LANGUAGE", "zh_TW:zh:en_US")]), "zh-TW,zh,en-US");
        // The plain locale speaks no language, and then no other is preferred to it.
        assert_eq!(told(&[("LANG", "C.UTF-8"), ("LANGUAGE", "zh_CN")]), "");
        assert_eq!(told(&[]), "");
    }

    #[test]
    fn this_system_tells_tags_without_a_comma_inside() {
        for tag in system() {
            assert!(!tag.is_empty() && tag.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'), "{tag}");
        }
    }
}
