load("//tensorboard/defs:defs.bzl", "tf_ts_library")

package(default_visibility = ["//tensorboard:internal"])

licenses(["notice"])

tf_ts_library(
    name = "keyboard_shortcuts",
    srcs = [
        "keyboard_shortcuts.ts",
    ],
)

tf_ts_library(
    name = "lang",
    srcs = [
        "lang.ts",
    ],
)

tf_ts_library(
    name = "run_names",
    srcs = [
        "run_names.ts",
    ],
)

tf_ts_library(
    name = "string",
    srcs = [
        "string.ts",
    ],
)

tf_ts_library(
    name = "types",
    srcs = [
        "types.ts",
    ],
)

tf_ts_library(
    name = "ngrx",
    srcs = [
        "ngrx.ts",
    ],
    deps = ["@npm//@ngrx/store"],
)

tf_ts_library(
    name = "value_formatter",
    srcs = [
        "value_formatter.ts",
    ],
)

tf_ts_library(
    name = "colors",
    srcs = [
        "colors.ts",
    ],
)

tf_ts_library(
    name = "dom",
    srcs = [
        "dom.ts",
    ],
)

tf_ts_library(
    name = "matcher",
    srcs = [
        "matcher.ts",
    ],
    deps = [
        "//tensorboard/webapp/experiments:types",
        "//tensorboard/webapp/runs:types",
    ],
)

tf_ts_library(
    name = "memoize",
    srcs = [
        "memoize.ts",
    ],
)

tf_ts_library(
    name = "ui_selectors",
    srcs = [
        "ui_selectors.ts",
    ],
    deps = [
        ":colors",
        ":lang",
        ":matcher",
        "//tensorboard/webapp:app_state",
        "//tensorboard/webapp/app_routing:types",
        "//tensorboard/webapp/app_routing/store",
        "//tensorboard/webapp/experiments/store:selectors",
        "//tensorboard/webapp/feature_flag/store",
        "//tensorboard/webapp/metrics:types",
        "//tensorboard/webapp/metrics/store",
        "//tensorboard/webapp/runs:types",
        "//tensorboard/webapp/runs/store:selectors",
        "//tensorboard/webapp/runs/store:types",
        "//tensorboard/webapp/settings",
        "//tensorboard/webapp/types",
        "@npm//@ngrx/store",
    ],
)

tf_ts_library(
    name = "util_tests",
    testonly = True,
    srcs = [
        "dom_test.ts",
        "keyboard_shortcuts_test.ts",
        "lang_test.ts",
        "matcher_test.ts",
        "memoize_test.ts",
        "ngrx_test.ts",
        "run_names_test.ts",
        "string_test.ts",
        "ui_selectors_test.ts",
        "value_formatter_test.ts",
    ],
    deps = [
        ":colors",
        ":dom",
        ":keyboard_shortcuts",
        ":lang",
        ":matcher",
        ":memoize",
        ":ngrx",
        ":run_names",
        ":string",
        ":ui_selectors",
        ":value_formatter",
        "//tensorboard/webapp:app_state",
        "//tensorboard/webapp:selectors",
        "//tensorboard/webapp/app_routing:testing",
        "//tensorboard/webapp/app_routing:types",
        "//tensorboard/webapp/app_routing/store:testing",
        "//tensorboard/webapp/experiments/store:testing",
        "//tensorboard/webapp/feature_flag/store:testing",
        "//tensorboard/webapp/runs/store:testing",
        "//tensorboard/webapp/settings:testing",
        "//tensorboard/webapp/testing:utils",
        "//tensorboard/webapp/types",
        "@npm//@ngrx/store",
        "@npm//@types/jasmine",
    ],
)
