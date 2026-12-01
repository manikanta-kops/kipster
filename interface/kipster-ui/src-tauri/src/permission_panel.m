// A small floating panel below the System Settings window. It shows one app as a
// file the person can drag into a privacy list, and follows the window.

#import <AppKit/AppKit.h>

static const CGFloat width = 440, height = 124, gap = 10;

@interface KipsterDragTile : NSView <NSDraggingSource>
@property(nonatomic, copy) NSURL *file;
@property(nonatomic, strong) NSImage *icon;
@end

@implementation KipsterDragTile
- (BOOL)acceptsFirstMouse:(NSEvent *)event { (void)event; return YES; }
- (BOOL)mouseDownCanMoveWindow { return NO; }
- (void)resetCursorRects { [self addCursorRect:self.bounds cursor:NSCursor.openHandCursor]; }
- (void)drawRect:(NSRect)dirty {
  (void)dirty;
  NSBezierPath *outline = [NSBezierPath bezierPathWithRoundedRect:NSInsetRect(self.bounds, 1, 1) xRadius:10 yRadius:10];
  [[NSColor colorWithWhite:1 alpha:0.07] setFill];
  [outline fill];
  CGFloat dashes[] = { 5, 4 };
  [outline setLineDash:dashes count:2 phase:0];
  [[NSColor colorWithWhite:1 alpha:0.3] setStroke];
  [outline stroke];
  [self.icon drawInRect:NSMakeRect(14, (NSHeight(self.bounds) - 36) / 2, 36, 36)];
}
- (void)mouseDragged:(NSEvent *)event {
  NSDraggingItem *item = [[NSDraggingItem alloc] initWithPasteboardWriter:self.file];
  NSPoint point = [self convertPoint:event.locationInWindow fromView:nil];
  [item setDraggingFrame:NSMakeRect(point.x - 24, point.y - 24, 48, 48) contents:self.icon];
  [self beginDraggingSessionWithItems:@[ item ] event:event source:self];
}
- (void)mouseDown:(NSEvent *)event { (void)event; }
- (NSDragOperation)draggingSession:(NSDraggingSession *)session sourceOperationMaskForDraggingContext:(NSDraggingContext)context {
  (void)session; (void)context;
  return NSDragOperationCopy | NSDragOperationLink | NSDragOperationGeneric;
}
@end

@interface KipsterPermissionPanel : NSPanel
@end

static KipsterPermissionPanel *current;

@implementation KipsterPermissionPanel {
  NSTimer *_timer;
  BOOL _seen;
}
- (BOOL)canBecomeKeyWindow { return NO; }

- (instancetype)initWithApp:(NSString *)path hint:(NSString *)hint {
  self = [super initWithContentRect:NSMakeRect(0, 0, width, height)
                          styleMask:NSWindowStyleMaskBorderless | NSWindowStyleMaskNonactivatingPanel
                            backing:NSBackingStoreBuffered defer:NO];
  self.releasedWhenClosed = NO;
  self.level = NSFloatingWindowLevel;
  self.hidesOnDeactivate = NO;
  self.opaque = NO;
  self.backgroundColor = NSColor.clearColor;
  self.hasShadow = YES;
  self.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary;
  self.appearance = [NSAppearance appearanceNamed:NSAppearanceNameDarkAqua];

  NSVisualEffectView *root = [[NSVisualEffectView alloc] initWithFrame:NSMakeRect(0, 0, width, height)];
  root.material = NSVisualEffectMaterialHUDWindow;
  root.state = NSVisualEffectStateActive;
  root.wantsLayer = YES;
  root.layer.cornerRadius = 16;
  root.layer.masksToBounds = YES;
  self.contentView = root;

  NSTextField *text = [NSTextField labelWithString:hint];
  text.font = [NSFont systemFontOfSize:13 weight:NSFontWeightMedium];
  text.frame = NSMakeRect(18, 88, width - 56, 20);
  text.lineBreakMode = NSLineBreakByTruncatingTail;
  [root addSubview:text];

  NSButton *close = [NSButton buttonWithImage:[NSImage imageWithSystemSymbolName:@"xmark" accessibilityDescription:@"Close"] target:self action:@selector(close)];
  close.bordered = NO;
  close.frame = NSMakeRect(width - 34, 88, 20, 20);
  [root addSubview:close];

  KipsterDragTile *tile = [[KipsterDragTile alloc] initWithFrame:NSMakeRect(14, 14, width - 28, 62)];
  tile.file = [NSURL fileURLWithPath:path isDirectory:YES];
  tile.icon = [NSWorkspace.sharedWorkspace iconForFile:path];
  tile.accessibilityElement = YES;
  tile.accessibilityRole = NSAccessibilityImageRole;
  tile.accessibilityLabel = hint;
  [root addSubview:tile];

  NSTextField *name = [NSTextField labelWithString:path.lastPathComponent.stringByDeletingPathExtension];
  name.font = [NSFont systemFontOfSize:14 weight:NSFontWeightSemibold];
  name.frame = NSMakeRect(62, 21, 260, 20);
  [tile addSubview:name];

  NSImageView *hand = [NSImageView imageViewWithImage:[NSImage imageWithSystemSymbolName:@"hand.draw" accessibilityDescription:nil]];
  hand.frame = NSMakeRect(NSWidth(tile.frame) - 44, 19, 24, 24);
  hand.contentTintColor = [NSColor colorWithWhite:1 alpha:0.7];
  [hand unregisterDraggedTypes];
  [tile addSubview:hand];
  return self;
}

// The on-screen frame of the System Settings window, in AppKit coordinates. Window
// bounds and owners need no Screen Recording permission.
- (BOOL)settingsFrame:(NSRect *)frame running:(BOOL *)running {
  NSRunningApplication *settings = [NSRunningApplication runningApplicationsWithBundleIdentifier:@"com.apple.systempreferences"].firstObject;
  *running = settings != nil && !settings.terminated;
  if (!*running) return NO;
  NSArray *windows = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
  for (NSDictionary *window in windows) {
    CGRect bounds;
    if ([window[(id)kCGWindowOwnerPID] intValue] != settings.processIdentifier || [window[(id)kCGWindowLayer] intValue] != 0) continue;
    if (!CGRectMakeWithDictionaryRepresentation((__bridge CFDictionaryRef)window[(id)kCGWindowBounds], &bounds) || bounds.size.width < 400 || bounds.size.height < 200) continue;
    *frame = NSMakeRect(bounds.origin.x, NSMaxY(NSScreen.screens.firstObject.frame) - CGRectGetMaxY(bounds), bounds.size.width, bounds.size.height);
    return YES;
  }
  return NO;
}

- (void)follow {
  NSRect settings;
  BOOL running = NO, found = [self settingsFrame:&settings running:&running];
  if (_seen && !running) { [self close]; return; }
  if (!found) {
    // Minimized or on another Space; the panel returns with the window.
    if (_seen) [self orderOut:nil];
    return;
  }
  _seen = YES;
  NSScreen *screen = NSScreen.mainScreen;
  for (NSScreen *each in NSScreen.screens) if (NSPointInRect(NSMakePoint(NSMidX(settings), NSMidY(settings)), each.frame)) screen = each;
  NSRect area = screen.visibleFrame;
  CGFloat x = MIN(MAX(NSMidX(settings) - width / 2, NSMinX(area)), NSMaxX(area) - width);
  CGFloat y = MIN(MAX(NSMinY(settings) - height - gap, NSMinY(area) + gap), NSMaxY(area) - height);
  [self setFrameOrigin:NSMakePoint(x, y)];
  if (!self.visible) [self orderFrontRegardless];
}

- (void)start {
  __weak KipsterPermissionPanel *panel = self;
  _timer = [NSTimer timerWithTimeInterval:0.1 repeats:YES block:^(NSTimer *timer) { (void)timer; [panel follow]; }];
  [NSRunLoop.mainRunLoop addTimer:_timer forMode:NSRunLoopCommonModes];
}
- (void)close {
  [_timer invalidate];
  _timer = nil;
  [super close];
  if (current == self) current = nil;
}
@end

// These run on the main thread.
void kipster_panel_show(const char *app, const char *hint) {
  [current close];
  current = [[KipsterPermissionPanel alloc] initWithApp:@(app) hint:@(hint)];
  [current start];
}
void kipster_panel_close(void) { [current close]; }
bool kipster_panel_open(void) { return current != nil; }
