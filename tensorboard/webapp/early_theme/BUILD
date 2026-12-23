load("//tensorboard/defs:defs.bzl", "tf_js_binary", "tf_ts_library")

package(default_visibility = ["//tensorboard:internal"])

licenses(["notice"])

tf_ts_library(
    name = "early_theme_lib",
    srcs = [
        "early_theme.ts",
        "early_theme_main.ts",
    ],
    deps = [
        "//tensorboard/webapp/feature_flag:types",
        "//tensorboard/webapp/persistent_settings/_data_source:types",
    ],
)

tf_js_binary(
    name = "early_theme_binary",
    compile = True,
    entry_point = "early_theme_main.ts",
    deps = [":early_theme_lib"],
)

tf_ts_library(
    name = "test_lib",
    testonly = True,
    srcs = ["early_theme_test.ts"],
    deps = [
        ":early_theme_lib",
        "//tensorboard/webapp/feature_flag:types",
        "//tensorboard/webapp/feature_flag/actions",
        "//tensorboard/webapp/feature_flag/store",
        "//tensorboard/webapp/feature_flag/store:feature_flag_metadata",
        "//tensorboard/webapp/feature_flag/store:testing",
        "//tensorboard/webapp/persistent_settings",
        "//tensorboard/webapp/persistent_settings/_data_source",
        "//tensorboard/webapp/persistent_settings/_data_source:types",
        "//tensorboard/webapp/webapp_data_source:feature_flag",
        "@npm//@types/jasmine",
    ],
)
