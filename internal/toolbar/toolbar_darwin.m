//go:build darwin && !server

#import <Cocoa/Cocoa.h>
#import <objc/runtime.h>

#include "_cgo_export.h"
#include "toolbar_darwin.h"

static NSToolbarItemIdentifier const kSearch = @"mead.search";
static NSToolbarItemIdentifier const kUpdate = @"mead.update";

// The space macOS leaves between the spacer and the title, in a window and in
// full screen.
static CGFloat const kTitleGap = 20;
static CGFloat const kTitleGapFullScreen = 4;

// An empty view before the title. It pushes the title past the sidebar, and the
// page's wordmark shows through it.
@interface MeadToolbarSpacer : NSView
@end

@implementation MeadToolbarSpacer
- (BOOL)mouseDownCanMoveWindow {
	return YES;
}
@end

@interface MeadToolbar : NSObject <NSToolbarDelegate>
@property(strong) NSToolbar *toolbar;
@property(strong) NSToolbarItem *search;
@property(strong) NSToolbarItem *update;
@property(strong) MeadToolbarSpacer *spacer;
@property CGFloat titleLeft;
@property BOOL fullScreen;
@end

@implementation MeadToolbar

- (instancetype)init {
	if (!(self = [super init])) {
		return nil;
	}
	// The raw values are toolbar.go's Button constants.
	_search = [self itemWithIdentifier:kSearch symbol:@"magnifyingglass" button:0];
	_update = [self itemWithIdentifier:kUpdate symbol:@"arrow.clockwise" button:1];
	_spacer = [[MeadToolbarSpacer alloc] initWithFrame:NSMakeRect(0, 0, 1, 10)];
	_toolbar = [[NSToolbar alloc] initWithIdentifier:@"mead.toolbar"];
	_toolbar.delegate = self;
	_toolbar.displayMode = NSToolbarDisplayModeIconOnly;
	_toolbar.allowsUserCustomization = NO;
	return self;
}

- (NSToolbarItem *)itemWithIdentifier:(NSToolbarItemIdentifier)identifier
                               symbol:(NSString *)symbol
                               button:(NSInteger)button {
	NSToolbarItem *item = [[NSToolbarItem alloc] initWithItemIdentifier:identifier];
	item.image = [NSImage imageWithSystemSymbolName:symbol accessibilityDescription:nil];
	item.bordered = YES;
	item.autovalidates = NO;
	item.tag = button;
	item.target = self;
	item.action = @selector(clicked:);
	return item;
}

- (NSArray<NSToolbarItemIdentifier> *)toolbarAllowedItemIdentifiers:(NSToolbar *)toolbar {
	return [self toolbarDefaultItemIdentifiers:toolbar];
}

- (NSArray<NSToolbarItemIdentifier> *)toolbarDefaultItemIdentifiers:(NSToolbar *)toolbar {
	return @[ NSToolbarFlexibleSpaceItemIdentifier, kUpdate, kSearch ];
}

- (NSToolbarItem *)toolbar:(NSToolbar *)toolbar
        itemForItemIdentifier:(NSToolbarItemIdentifier)identifier
    willBeInsertedIntoToolbar:(BOOL)inserted {
	return [identifier isEqual:kSearch] ? self.search : self.update;
}

- (void)clicked:(NSToolbarItem *)item {
	meadToolbarClicked((int)item.tag);
}

- (void)addToWindow:(NSWindow *)window {
	window.toolbar = self.toolbar;
	window.toolbarStyle = NSWindowToolbarStyleUnified;
	// The page draws the line under the toolbar, beside the sidebar only.
	window.titlebarSeparatorStyle = NSTitlebarSeparatorStyleNone;
	window.titleVisibility = NSWindowTitleVisible;

	NSTitlebarAccessoryViewController *leading = [NSTitlebarAccessoryViewController new];
	leading.view = self.spacer;
	leading.layoutAttribute = NSLayoutAttributeLeading;
	[window addTitlebarAccessoryViewController:leading];

	// Full screen hides the window buttons, so the spacer starts somewhere else.
	for (NSNotificationName name in @[ NSWindowDidEnterFullScreenNotification, NSWindowDidExitFullScreenNotification ]) {
		[NSNotificationCenter.defaultCenter addObserver:self selector:@selector(fullScreenChanged:) name:name object:window];
	}
}

- (void)apply:(MeadToolbarState)state to:(NSWindow *)window {
	window.title = @(state.title);
	window.subtitle = @(state.subtitle);

	self.search.label = @(state.searchLabel);
	self.search.toolTip = @(state.searchHint);
	self.search.enabled = state.enabled;

	self.update.label = @(state.updateLabel);
	self.update.title = @(state.updateLabel);
	self.update.enabled = state.enabled && !state.updating;

	self.titleLeft = state.titleLeft;
	[self alignTitle];
}

- (void)fullScreenChanged:(NSNotification *)notification {
	self.fullScreen = [notification.name isEqual:NSWindowDidEnterFullScreenNotification];
	[self alignTitle];
}

// Sizes the spacer so the title starts at titleLeft. It comes after the window
// buttons, and where that is depends on the macOS version.
- (void)alignTitle {
	[self.spacer.window layoutIfNeeded];
	CGFloat gap = self.fullScreen ? kTitleGapFullScreen : kTitleGap;
	CGFloat start = [self.spacer convertPoint:NSZeroPoint toView:nil].x;
	[self.spacer setFrameSize:NSMakeSize(MAX(1, self.titleLeft - gap - start), 10)];
}

@end

void meadToolbarApply(void *handle, MeadToolbarState state) {
	static char key;
	NSWindow *window = (__bridge NSWindow *)handle;
	MeadToolbar *toolbar = objc_getAssociatedObject(window, &key);
	if (!toolbar) {
		toolbar = [MeadToolbar new];
		objc_setAssociatedObject(window, &key, toolbar, OBJC_ASSOCIATION_RETAIN);
		[toolbar addToWindow:window];
	}
	[toolbar apply:state to:window];
}
