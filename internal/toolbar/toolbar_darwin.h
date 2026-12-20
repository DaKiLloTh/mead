#pragma once

#include <stdbool.h>

typedef struct {
	const char *title;
	const char *subtitle;
	const char *searchLabel;
	const char *searchHint;
	const char *updateLabel;
	bool updating;
	bool enabled;
	double titleLeft;
} MeadToolbarState;

void meadToolbarApply(void *window, MeadToolbarState state);
